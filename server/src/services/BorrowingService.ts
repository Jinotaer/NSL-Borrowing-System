import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCode, nextCodes, ItemKind } from '../utils/ids';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AuditService } from './AuditService';
import { BarcodeService } from './BarcodeService';
import { BatchStatus, TxnStatus } from '../types/domain';

interface BorrowInput {
  borrower: {
    borrowerType: 'STUDENT' | 'FACULTY';
    studentId: string;
    fullName: string;
    course?: string;
    yearLevel?: string;
    college: string;
    instructor?: string;
  };
  // `itemId` is the catalog record and `unitId` the exact physical item -- staff
  // scans a unit's barcode, so the unit is the thing being claimed. Each item
  // becomes its own BorrowingTransaction; every transaction inherits the batch's
  // staff-set expectedReturnAt.
  items: {
    itemKind: ItemKind;
    itemId: string;
    unitId: string;
    conditionBefore?: any;
    notes?: string;
  }[];
  expectedReturnAt: string;
}

// Prefer naming the exact unit that could not be claimed, so the counter says
// "EQ-0007 is not available" rather than the whole catalog's code.
function claimedLabel(catalog: any, unitId: string): string {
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

// Both registries are lendable, so the claim is dispatched on itemKind. The
// whole borrow -- batch, every item transaction, every unit claim -- runs in one
// MongoDB transaction: if it fails part-way, no item is left marked BORROWED
// with no transaction recording it.
export const BorrowingService = {
  async create(input: BorrowInput, processedBy: string, workstation?: string) {
    if (!input.items?.length) throw new ValidationError('At least one item is required');
    const expectedReturnAt = futureDate(input.expectedReturnAt, 'Expected return');

    const session = await mongoose.startSession();
    try {
      let batch: any;
      let transactions: any[] = [];
      await session.withTransaction(async () => {
        const borrowedAt = new Date();
        // Mint every code on the caller's session: a rollback must also unwind
        // the counters, otherwise a failed borrow burns transaction numbers.
        const batchId = await nextCode('BRW', session);
        const transactionIds = await nextCodes('TXN', input.items.length, session);

        transactions = [];
        for (let index = 0; index < input.items.length; index += 1) {
          const req = input.items[index];
          let claimed: any;
          let catalog: any;

          if (req.itemKind === 'EQUIPMENT') {
            catalog = await EquipmentRepository.findByEquipmentId(req.itemId, session);
            if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, `Equipment ${req.itemId} not found`);
            if (!catalog.active) throw new AppError(ErrorCodes.EQUIPMENT_UNAVAILABLE, `${catalog.code} is archived`, 409);
            claimed = await EquipmentRepository.claimUnitAvailable(req.itemId, req.unitId, session);
            if (!claimed) {
              throw new AppError(
                ErrorCodes.EQUIPMENT_UNAVAILABLE,
                `${claimedLabel(catalog, req.unitId)} is not available`,
                409,
              );
            }
          } else {
            catalog = await ApparatusRepository.findByApparatusId(req.itemId, session);
            if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, `Apparatus ${req.itemId} not found`);
            claimed = await ApparatusRepository.claimUnitAvailable(req.itemId, req.unitId, session);
            if (!claimed) {
              throw new AppError(
                ErrorCodes.EQUIPMENT_UNAVAILABLE,
                `${claimedLabel(catalog, req.unitId)} is not available`,
                409,
              );
            }
          }

          if (claimed.unit.status === 'RETIRED') {
            throw new AppError(ErrorCodes.BARCODE_RETIRED, `${claimed.unit.code} is retired`, 409);
          }

          const item = {
            itemKind: req.itemKind,
            itemId: req.itemId,
            unitId: req.unitId,
            code: claimed.unit.code,
            catalogCode: catalog.code,
            name: catalog.name,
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
              quantityDelta: -1,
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
              expectedReturnAt,
              status: 'ACTIVE',
              processedBy,
            },
            session,
          );
          transactions.push(txn);

          await SyncQueueRepository.enqueue(
            {
              operationId: newId(),
              entityType: 'borrowingTransaction',
              entityId: txn.transactionId,
              operation: 'CREATE',
              payload: txn.toObject(),
              status: 'PENDING',
              attempts: 0,
            },
            session,
          );
        }

        batch = await BorrowingRepository.createBatch(
          {
            batchId,
            borrower: input.borrower,
            borrowedAt,
            expectedReturnAt,
            processedBy,
            itemCount: transactions.length,
          },
          session,
        );

        await SyncQueueRepository.enqueue(
          {
            operationId: newId(),
            entityType: 'borrowBatch',
            entityId: batch.batchId,
            operation: 'CREATE',
            payload: batch.toObject(),
            status: 'PENDING',
            attempts: 0,
          },
          session,
        );
      });

      await AuditService.record({
        actorId: processedBy,
        action: 'BORROW_CREATE',
        entityType: 'borrowBatch',
        entityId: batch.batchId,
        newValues: { transactions: transactions.map((t) => t.transactionId) },
        workstation,
      });
      return { batch, transactions };
    } finally {
      await session.endSession();
    }
  },

  async getById(transactionId: string) {
    const txn = await BorrowingRepository.findByTransactionId(transactionId);
    if (!txn) return null;
    const batch = await BorrowingRepository.findBatch(txn.batchId);
    return {
      ...txn.toObject(),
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

  // Returns desk: scan the physical item, not the transaction. The barcode
  // resolves the unit; the loan record supplies the TXN and borrower. A settled
  // record is returned too, so an already-returned item is shown as history
  // rather than looking like an unknown barcode.
  async lookupReturnByCode(code: string) {
    const item = await BarcodeService.lookup(code);
    const unitId = item.kind === 'EQUIPMENT' ? item.equipment.unitId : item.apparatus.unitId;
    const active = await BorrowingRepository.findActiveByUnit(unitId);
    const latest = active ?? (await BorrowingRepository.findLatestByUnit(unitId));
    return {
      item,
      latestTransaction: latest
        ? {
            transactionId: latest.transactionId,
            status: latest.status,
            returnedAt: latest.returnedAt ?? null,
          }
        : null,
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
  // Derived overdue check used by reports and UI badges. One item per txn.
  isOverdue(txn: any, now = new Date()) {
    return txn?.status === 'ACTIVE' && new Date(txn.expectedReturnAt) < now;
  },
};
