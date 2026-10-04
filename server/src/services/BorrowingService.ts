import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId } from '../utils/ids';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { IdCustodyModel } from '../models/IdCustody';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AuditService } from './AuditService';

interface BorrowInput {
  borrower: { borrowerType: 'STUDENT' | 'FACULTY'; fullName: string; institutionalIdNumber: string; courseOrProgram?: string; department: string; contactInfo?: string };
  items: { equipmentId: string; unitId: string; conditionBefore?: any; notes?: string }[];
  expectedReturnAt: string;
  idSurrendered: boolean;
}

// All-or-nothing borrowing: MongoDB transaction wraps txn + unit claim + movement + custody + sync.
// Crash mid-way → transaction aborts → no "borrowed on paper but AVAILABLE in DB" state.
// Individual (QR-tracked) units only — one unit per line, quantity is always 1.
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
          const eq = await EquipmentRepository.findByEquipmentId(req.equipmentId, session);
          if (!eq || !eq.active) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, `Equipment ${req.equipmentId} not found`);
          if ((eq as any).trackingType !== 'INDIVIDUAL') throw new ValidationError(`Equipment ${eq.name} is not individually tracked`);
          if (!req.unitId) throw new ValidationError('unitId required for individual equipment');
          // Atomic claim prevents double-borrow race (see repository).
          const claimed = await EquipmentUnitRepository.claimAvailable(req.unitId, session);
          if (!claimed) throw new AppError(ErrorCodes.EQUIPMENT_UNAVAILABLE, `Unit ${req.unitId} is not available`, 409);
          if (claimed.status === 'RETIRED' as any) throw new AppError(ErrorCodes.QR_RETIRED, 'Unit is retired', 409);
          items.push({ equipmentId: req.equipmentId, unitId: req.unitId, qrCode: (claimed as any).qrCode, quantity: 1, conditionBefore: req.conditionBefore || 'GOOD', notes: req.notes, returnedQuantity: 0 });
          await InventoryMovementModel.create([{ movementId: newId(), equipmentId: req.equipmentId, unitId: req.unitId, type: 'BORROW', quantityDelta: -1, reason: 'Borrow', performedBy: processedBy, timestamp: new Date() }], { session });
        }

        const transactionId = newId();
        txn = await BorrowingRepository.create({
          transactionId, borrower: input.borrower, items,
          borrowedAt: new Date(), expectedReturnAt, status: 'ACTIVE', processedBy,
        }, session);

        await IdCustodyModel.create([{
          transactionId, surrendered: input.idSurrendered,
          surrenderedAt: input.idSurrendered ? new Date() : undefined,
          returned: false, recordedBy: processedBy,
        }], { session });

        await SyncQueueRepository.enqueue({
          operationId: newId(), entityType: 'borrowingTransaction', entityId: transactionId,
          operation: 'CREATE', payload: txn.toObject(), status: 'PENDING', attempts: 0,
        });
      });

      await AuditService.record({ actorId: processedBy, action: 'BORROW_CREATE', entityType: 'borrowingTransaction', entityId: txn.transactionId, newValues: { items: txn.items.length }, workstation });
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
  // Derived overdue check used by reports and UI badges.
  isOverdue(txn: any, now = new Date()) {
    const outstanding = txn.items.reduce((s: number, i: any) => s + (i.quantity - (i.returnedQuantity || 0)), 0);
    return outstanding > 0 && new Date(txn.expectedReturnAt) < now;
  },
};
