import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { UserRepository } from '../repositories/UserRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCode, nextCodes, ItemKind } from '../utils/ids';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { AuditService } from './AuditService';
import { BarcodeService } from './BarcodeService';
import { SemesterService } from './SemesterService';
import { BatchStatus, TxnStatus } from '../types/domain';
import { groupStatus } from '../models/apparatusGroup';
import { ChemicalTransactionDoc } from '../models/ChemicalTransaction';
import { chemicalTransactionView, recordChemicalUsage } from './ChemicalService';

type LendableItemInput = {
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  quantity?: number;
  conditionBefore?: any;
  notes?: string;
};

type ChemicalItemInput = {
  itemKind: 'CHEMICAL';
  chemicalId: string;
  amount: number;
};

interface BorrowInput {
  borrower: {
    borrowerType: 'STUDENT' | 'FACULTY';
    studentId: string;
    fullName: string;
    course?: string;
    yearLevel?: string;
    college: string;
    instructor?: string;
    department?: string;
  };
  // Equipment lines point at one unit. Apparatus lines point at the catalog and
  // its one group, plus the number of pieces the student takes. Each line becomes
  // one BorrowingTransaction; every transaction inherits the batch deadline.
  // Chemical lines are consumables: they deduct stock into one CHT receipt and
  // never produce a returnable transaction.
  items: (LendableItemInput | ChemicalItemInput)[];
  expectedReturnAt?: string;
}

function borrowedQuantity(value: unknown, itemKind: ItemKind): number {
  const quantity = Number(value ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) {
    throw new ValidationError('Quantity must be a whole number from 1 to 500');
  }
  if (itemKind === 'EQUIPMENT' && quantity !== 1) {
    throw new ValidationError('Equipment is borrowed one item at a time');
  }
  return quantity;
}

function claimedLabel(catalog: any, unitId: string, itemKind: ItemKind, quantity: number): string {
  if (itemKind === 'APPARATUS') {
    const group = catalog?.group;
    if (group?.groupId === unitId) {
      return `${group.code} (${group.quantities?.available ?? 0} available)`;
    }
    return catalog?.group?.code ?? catalog?.code ?? 'That item';
  }
  const unit = (catalog?.units ?? []).find((u: any) => u.unitId === unitId);
  return unit?.code ?? catalog?.code ?? 'That item';
}

function futureDate(value: string, label: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date <= new Date()) {
    throw new ValidationError(`${label} must be in the future`);
  }
  return date;
}

/** Roll the item transactions of a batch into the receipt-level status. */
export function deriveBatchStatus(statuses: TxnStatus[]): BatchStatus {
  if (statuses.length === 0) return 'CANCELLED';
  if (statuses.every((s) => s === 'CANCELLED')) return 'CANCELLED';
  if (statuses.every((s) => s === 'COMPLETED')) return 'COMPLETED';
  if (statuses.some((s) => s === 'COMPLETED')) return 'PARTIALLY_RETURNED';
  return 'ACTIVE';
}

// Both registries are lendable. Equipment claims one unit; apparatus claims a
// quantity from one group. The whole borrow -- batch, every transaction, every
// stock claim and movement -- runs in one MongoDB transaction.
export const BorrowingService = {
  async create(input: BorrowInput, processedBy: string, workstation?: string) {
    if (!input.items?.length) throw new ValidationError('At least one item is required');

    const lendableItems = input.items.filter(
      (item): item is LendableItemInput => item.itemKind !== 'CHEMICAL',
    );
    const chemicalItems = input.items.filter(
      (item): item is ChemicalItemInput => item.itemKind === 'CHEMICAL',
    );
    // Chemicals have no due date. Only a checkout with equipment or apparatus
    // needs a return schedule.
    const expectedReturnAt = lendableItems.length
      ? futureDate(input.expectedReturnAt ?? '', 'Expected return')
      : undefined;

    // A borrowing belongs to the semester that covers today. Check before the
    // session opens so a refused request never consumes BRW/TXN counter values.
    const borrowedAt = new Date();
    await SemesterService.requireActiveAt(borrowedAt);

    const session = await mongoose.startSession();
    try {
      let batch: any = null;
      let transactions: any[] = [];
      let chemicalReceipt: ChemicalTransactionDoc | undefined;
      await session.withTransaction(async () => {
        if (lendableItems.length) {
          // Mint every code on the caller's session: a rollback must also unwind
          // the counters, otherwise a failed borrow burns transaction numbers.
          const batchId = await nextCode('BRW', session);
          const transactionIds = await nextCodes('TXN', lendableItems.length, session);
          const dueAt = expectedReturnAt!;

          transactions = [];
          for (let index = 0; index < lendableItems.length; index += 1) {
            const req = lendableItems[index];
            const quantity = borrowedQuantity(req.quantity, req.itemKind);
            let catalog: any;
            let itemCode: string;
            let movementDelta: number;

            if (req.itemKind === 'EQUIPMENT') {
              if (quantity !== 1) {
                throw new ValidationError('Equipment is borrowed one item at a time');
              }
              catalog = await EquipmentRepository.findByEquipmentId(req.itemId, session);
              if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, `Equipment ${req.itemId} not found`);
              if (!catalog.active) throw new AppError(ErrorCodes.EQUIPMENT_UNAVAILABLE, `${catalog.code} is archived`, 409);
              const claimed = await EquipmentRepository.claimUnitAvailable(req.itemId, req.unitId, session);
              if (!claimed) {
                throw new AppError(
                  ErrorCodes.EQUIPMENT_UNAVAILABLE,
                  `${claimedLabel(catalog, req.unitId, 'EQUIPMENT', 1)} is not available`,
                  409,
                );
              }
              if (claimed.unit.status === 'RETIRED') {
                throw new AppError(ErrorCodes.BARCODE_RETIRED, `${claimed.unit.code} is retired`, 409);
              }
              itemCode = claimed.unit.code;
              movementDelta = -1;
            } else {
              catalog = await ApparatusRepository.findByApparatusId(req.itemId, session);
              if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, `Apparatus ${req.itemId} not found`);
              if (catalog.disposable) {
                throw new AppError(
                  ErrorCodes.EQUIPMENT_UNAVAILABLE,
                  `${catalog.group?.code ?? catalog.code} is disposable and cannot be borrowed`,
                  409,
                );
              }
              if (!catalog.group?.openingVerifiedAt) {
                throw new AppError(
                  ErrorCodes.EQUIPMENT_UNAVAILABLE,
                  `${catalog.group?.code ?? catalog.code} has not had its opening count verified`,
                  409,
                );
              }
              const claimed = await ApparatusRepository.claimGroupAvailable(
                req.itemId,
                req.unitId,
                quantity,
                session,
              );
              if (!claimed) {
                throw new AppError(
                  ErrorCodes.EQUIPMENT_UNAVAILABLE,
                  `${claimedLabel(catalog, req.unitId, 'APPARATUS', quantity)} does not have ${quantity} available`,
                  409,
                );
              }
              itemCode = claimed.group.code;
              movementDelta = -quantity;
            }

            const item = {
              itemKind: req.itemKind,
              itemId: req.itemId,
              unitId: req.unitId,
              code: itemCode,
              catalogCode: catalog.code,
              name: catalog.name,
              quantity,
              returnedQuantity: 0,
              conditionBefore: req.conditionBefore || 'GOOD',
              notes: req.notes,
            };

            await InventoryMovementModel.create(
              [{
                movementId: newId(),
                itemKind: req.itemKind,
                itemId: req.itemId,
                unitId: req.unitId,
                type: 'BORROW',
                quantity,
                quantityDelta: movementDelta,
                fromBucket: 'available',
                toBucket: 'borrowed',
                transactionId: transactionIds[index],
                reason: 'Borrow',
                performedBy: processedBy,
                timestamp: borrowedAt,
              }],
              { session },
            );

            const txn = await BorrowingRepository.create(
              {
                transactionId: transactionIds[index],
                batchId,
                borrower: input.borrower,
                item,
                borrowedAt,
                expectedReturnAt: dueAt,
                status: 'ACTIVE',
                processedBy,
              },
              session,
            );
            transactions.push(txn);
          }

          batch = await BorrowingRepository.createBatch(
            {
              batchId,
              borrower: input.borrower,
              borrowedAt,
              expectedReturnAt: dueAt,
              processedBy,
              itemCount: transactions.length,
            },
            session,
          );
        }

        if (chemicalItems.length) {
          chemicalReceipt = await recordChemicalUsage(
            {
              borrower: input.borrower,
              items: chemicalItems.map((item) => ({
                chemicalId: item.chemicalId,
                amount: item.amount,
              })),
            },
            processedBy,
            session,
          );
        }
      });

      if (batch) {
        await AuditService.record({
          actorId: processedBy,
          action: 'BORROW_CREATE',
          entityType: 'borrowBatch',
          entityId: batch.batchId,
          newValues: { transactions: transactions.map((t) => t.transactionId) },
          workstation,
        });
      }
      if (chemicalReceipt) {
        await AuditService.record({
          actorId: processedBy,
          action: 'CHEMICAL_USED',
          entityType: 'ChemicalTransaction',
          entityId: chemicalReceipt.transactionId,
          newValues: {
            borrower: input.borrower.studentId,
            lines: chemicalReceipt.lines.map((line) => ({
              code: line.code,
              amountMilli: line.amountMilli,
            })),
          },
          workstation,
        });
      }

      const staff = chemicalReceipt ? await UserRepository.findByPublicId(processedBy) : null;
      return {
        batch,
        transactions,
        chemicalUsage: chemicalReceipt
          ? chemicalTransactionView(chemicalReceipt, staff?.fullName)
          : null,
      };
    } finally {
      await session.endSession();
    }
  },

  async getById(transactionId: string) {
    const txn = await BorrowingRepository.findByTransactionId(transactionId);
    if (!txn) return null;
    const batch = await BorrowingRepository.findBatch(txn.batchId);
    // `processedBy` stores the staff user's publicId. Resolve it here so the
    // transaction read shows a person, not a UUID the UI would have to decode.
    const staff = await UserRepository.findByPublicId(txn.processedBy);
    return {
      ...txn.toObject(),
      processedByName: staff?.fullName ?? null,
      batch: batch
        ? {
            batchId: batch.batchId,
            borrowedAt: batch.borrowedAt,
            expectedReturnAt: batch.expectedReturnAt,
            itemCount: batch.itemCount,
          }
        : null,
    };
  },

  async getBatch(batchId: string) {
    const batch = await BorrowingRepository.findBatch(batchId);
    if (!batch) return null;
    const transactions = await BorrowingRepository.findByBatchId(batchId);
    return {
      ...batch.toObject(),
      status: deriveBatchStatus(transactions.map((t) => t.status)),
      transactions,
    };
  },

  // Returns desk: scan the item/group, not the transaction. The barcode resolves
  // the unit/group; the loan record supplies the TXN and borrower. A settled
  // record is returned too, so an already-returned item is shown as history
  // rather than looking like an unknown barcode.
  async lookupReturnByCode(code: string) {
    const item = await BarcodeService.lookup(code);
    if (item.kind === 'CHEMICAL') {
      throw new AppError(
        ErrorCodes.INVALID_BARCODE,
        'That is a chemical, not a borrowable item. Record usage on the Chemical Usage page.',
        400,
      );
    }
    const unitId = item.kind === 'EQUIPMENT' ? item.equipment!.unitId : item.apparatus!.unitId;
    const active = await BorrowingRepository.findActiveByUnit(unitId);
    const latest = active[0] ?? (await BorrowingRepository.findLatestByUnit(unitId));
    const view = (txn: any) => ({
      transactionId: txn.transactionId,
      status: txn.status,
      returnedAt: txn.returnedAt ?? null,
      borrowedAt: txn.borrowedAt ?? null,
      expectedReturnAt: txn.expectedReturnAt ?? null,
      borrowerName: txn.borrower?.fullName ?? null,
      borrowerId: txn.borrower?.studentId ?? null,
      quantity: txn.item?.quantity ?? 1,
      returnedQuantity: txn.item?.returnedQuantity ?? 0,
      remainingQuantity: Math.max(
        0,
        (txn.item?.quantity ?? 1) - (txn.item?.returnedQuantity ?? 0),
      ),
    });
    return {
      item,
      latestTransaction: latest ? view(latest) : null,
      activeTransactions: active.map(view),
    };
  },

  getOverdue() {
    return BorrowingRepository.findOverdue();
  },
  getActive() {
    return BorrowingRepository.findActive();
  },
  getReturned() {
    return BorrowingRepository.findReturned();
  },
  // Derived overdue check used by reports and UI badges.
  isOverdue(txn: any, now = new Date()) {
    return txn?.status === 'ACTIVE' && new Date(txn.expectedReturnAt) < now;
  },
};
