import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId } from '../utils/ids';
import { ReturnRecordModel } from '../models/ReturnRecord';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ConditionLogModel } from '../models/ConditionLog';
import { IdCustodyModel } from '../models/IdCustody';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AuditService } from './AuditService';

interface ReturnInput {
  items: { equipmentId: string; unitId: string; quantity: number; conditionAfter?: any; note?: string }[];
  idReturned?: boolean;
  notes?: string;
}

export const ReturnService = {
  async processReturn(transactionId: string, input: ReturnInput, processedBy: string) {
    const session = await mongoose.startSession();
    try {
      let record: any;
      await session.withTransaction(async () => {
        const txn: any = await BorrowingRepository.findByTransactionId(transactionId);
        if (!txn) throw new NotFoundError(ErrorCodes.TRANSACTION_NOT_FOUND, 'Transaction not found');
        if (txn.status === 'COMPLETED' || txn.status === 'CANCELLED') {
          throw new ValidationError(`Transaction is already ${txn.status}`);
        }

        for (const r of input.items) {
          if (!r.unitId) throw new ValidationError('unitId required for individual equipment');
          const line = txn.items.find((i: any) => i.equipmentId === r.equipmentId && i.unitId === r.unitId);
          if (!line) throw new NotFoundError(ErrorCodes.TRANSACTION_NOT_FOUND, 'Item not part of this transaction');
          const outstanding = line.quantity - (line.returnedQuantity || 0);
          if (r.quantity > outstanding) {
            throw new AppError(ErrorCodes.RETURN_EXCEEDS_BORROWED, `Return qty ${r.quantity} exceeds outstanding ${outstanding}`, 400);
          }
          line.returnedQuantity += r.quantity;

          const eq = await EquipmentRepository.findByEquipmentId(r.equipmentId, session);
          if (!eq || (eq as any).trackingType !== 'INDIVIDUAL') throw new ValidationError('Only individually tracked units can be returned');
          // Map post-return condition to unit status.
          const to = r.conditionAfter === 'DAMAGED' ? 'DAMAGED' : r.conditionAfter === 'MISSING' ? 'LOST' : 'AVAILABLE';
          await EquipmentUnitRepository.releaseTo(r.unitId, to as any, session);
          await InventoryMovementModel.create([{
            movementId: newId(), equipmentId: r.equipmentId, unitId: r.unitId,
            type: r.conditionAfter === 'DAMAGED' ? 'DAMAGED' : r.conditionAfter === 'MISSING' ? 'LOST' : 'RETURN',
            quantityDelta: 1, performedBy: processedBy, transactionId, timestamp: new Date(),
          }], { session });
          if (r.conditionAfter && r.conditionAfter !== line.conditionBefore) {
            await ConditionLogModel.create([{
              logId: newId(), equipmentId: r.equipmentId, unitId: r.unitId,
              previousCondition: line.conditionBefore, newCondition: r.conditionAfter,
              notes: r.note, recordedBy: processedBy, timestamp: new Date(),
            }], { session });
          }
        }

        const totalOutstanding = txn.items.reduce((s: number, i: any) => s + (i.quantity - i.returnedQuantity), 0);
        const totalBorrowed = txn.items.reduce((s: number, i: any) => s + i.quantity, 0);
        const totalReturned = totalBorrowed - totalOutstanding;
        txn.status = totalOutstanding === 0 ? 'COMPLETED' : totalReturned > 0 ? 'PARTIALLY_RETURNED' : 'ACTIVE';
        if (txn.status === 'COMPLETED') txn.returnedAt = new Date();
        await BorrowingRepository.save(txn, session);

        record = (await ReturnRecordModel.create([{
          returnId: newId(), transactionId, returnedItems: input.items.map((i) => ({
            equipmentId: i.equipmentId, unitId: i.unitId, quantity: i.quantity,
            conditionAfter: i.conditionAfter || 'GOOD', note: i.note,
          })), returnedAt: new Date(), processedBy, idReturned: input.idReturned, notes: input.notes,
        }], { session }))[0];

        if (input.idReturned) {
          await IdCustodyModel.findOneAndUpdate({ transactionId }, { returned: true, returnedAt: new Date() }, { session });
        }
        await SyncQueueRepository.enqueue({
          operationId: newId(), entityType: 'returnRecord', entityId: record.returnId,
          operation: 'CREATE', payload: record.toObject(), status: 'PENDING', attempts: 0,
        });
      });

      await AuditService.record({ actorId: processedBy, action: 'RETURN_PROCESS', entityType: 'borrowingTransaction', entityId: transactionId, newValues: { returnId: record.returnId } });
      return record;
    } finally {
      await session.endSession();
    }
  },
};
