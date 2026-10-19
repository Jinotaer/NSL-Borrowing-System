import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, ItemKind } from '../utils/ids';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { IdCustodyModel } from '../models/IdCustody';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AuditService } from './AuditService';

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
  // `itemId` is the catalog record and `unitId` the exact physical item — staff
  // scans a unit's barcode, so the unit is the thing being claimed.
  items: { itemKind: ItemKind; itemId: string; unitId: string; conditionBefore?: any; notes?: string }[];
  expectedReturnAt: string;
  idSurrendered: boolean;
}

// Prefer naming the exact unit that could not be claimed, so the counter says
// "EQ-0007 is not available" rather than the whole catalog's code.
function claimedLabel(catalog: any, unitId: string): string {
  const unit = (catalog?.units ?? []).find((u: any) => u.unitId === unitId);
  return unit?.code ?? catalog?.code ?? 'That item';
}

// Both registries are lendable, so the claim is dispatched on itemKind. The
// whole thing runs in one MongoDB transaction: if it fails part-way, no item is
// left marked BORROWED with no transaction recording it.
export const BorrowingService = {
  async create(input: BorrowInput, processedBy: string, workstation?: string) {
    const expectedReturnAt = new Date(input.expectedReturnAt);
    if (expectedReturnAt <= new Date()) throw new ValidationError('Expected return must be in the future');

    const session = await mongoose.startSession();
    try {
      let txn: any;
      await session.withTransaction(async () => {
        const items: any[] = [];

        for (const req of input.items) {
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

          items.push({
            itemKind: req.itemKind,
            itemId: req.itemId,
            unitId: req.unitId,
            code: claimed.unit.code,
            catalogCode: catalog.code,
            name: catalog.name,
            quantity: 1,
            conditionBefore: req.conditionBefore || 'GOOD',
            notes: req.notes,
            returnedQuantity: 0,
          });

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
              timestamp: new Date(),
            }],
            { session },
          );
        }

        const transactionId = newId();
        txn = await BorrowingRepository.create(
          {
            transactionId,
            borrower: input.borrower,
            items,
            borrowedAt: new Date(),
            expectedReturnAt,
            status: 'ACTIVE',
            processedBy,
          },
          session,
        );

        await IdCustodyModel.create(
          [{
            transactionId,
            surrendered: input.idSurrendered,
            surrenderedAt: input.idSurrendered ? new Date() : undefined,
            returned: false,
            recordedBy: processedBy,
          }],
          { session },
        );

        await SyncQueueRepository.enqueue({
          operationId: newId(),
          entityType: 'borrowingTransaction',
          entityId: transactionId,
          operation: 'CREATE',
          payload: txn.toObject(),
          status: 'PENDING',
          attempts: 0,
        });
      });

      await AuditService.record({
        actorId: processedBy,
        action: 'BORROW_CREATE',
        entityType: 'borrowingTransaction',
        entityId: txn.transactionId,
        newValues: { items: txn.items.length },
        workstation,
      });
      return txn;
    } finally {
      await session.endSession();
    }
  },

  getById(transactionId: string) {
    return BorrowingRepository.findByTransactionId(transactionId);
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
    const outstanding = txn.items.reduce(
      (s: number, i: any) => s + (i.quantity - (i.returnedQuantity || 0)),
      0,
    );
    return outstanding > 0 && new Date(txn.expectedReturnAt) < now;
  },
};