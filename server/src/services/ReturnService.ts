import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId } from '../utils/ids';
import { ReturnRecordModel } from '../models/ReturnRecord';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ConditionLogModel } from '../models/ConditionLog';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { Condition } from '../types/domain';
import { AuditService } from './AuditService';

interface ReturnInput {
  conditionAfter?: Condition;
  note?: string;
  notes?: string;
}

// Mirror of BorrowingService: one transaction is one physical item. The release
// is dispatched on itemKind so both registries come back to AVAILABLE (or
// DAMAGED/LOST) inside the same transaction as the status change.
export const ReturnService = {
  async processReturn(transactionId: string, input: ReturnInput, processedBy: string) {
    const session = await mongoose.startSession();
    try {
      let record: any;
      await session.withTransaction(async () => {
        // Read on the caller's session: a return must judge the transaction
        // from the same snapshot it later writes, otherwise two returns can
        // each read the old document and the last save wins.
        const txn: any = await BorrowingRepository.findByTransactionId(transactionId, session);
        if (!txn) throw new NotFoundError(ErrorCodes.TRANSACTION_NOT_FOUND, 'Transaction not found');
        if (txn.status !== 'ACTIVE') {
          throw new ValidationError(`Transaction is already ${txn.status.toLowerCase()}`);
        }

        const item = txn.item;
        const conditionAfter: Condition = input.conditionAfter || 'GOOD';
        const to = conditionAfter === 'DAMAGED' ? 'DAMAGED' : conditionAfter === 'MISSING' ? 'LOST' : 'AVAILABLE';

        const released = item.itemKind === 'EQUIPMENT'
          ? await EquipmentRepository.releaseUnitTo(
              item.itemId, item.unitId, to as any, conditionAfter, session,
            )
          : await ApparatusRepository.releaseUnitTo(
              item.itemId, item.unitId, to as any, conditionAfter, session,
            );
        if (!released) {
          // Never complete the transaction while the physical item is still
          // marked BORROWED: a silently missed update leaves the inventory
          // lying about where the item is.
          throw new NotFoundError(
            ErrorCodes.NOT_FOUND,
            `${item.code} no longer exists in its catalog -- the return was not recorded`,
          );
        }

        await InventoryMovementModel.create(
          [{
            movementId: newId(),
            itemKind: item.itemKind,
            itemId: item.itemId,
            unitId: item.unitId,
            type:
              conditionAfter === 'DAMAGED'
                ? 'DAMAGED'
                : conditionAfter === 'MISSING'
                ? 'LOST'
                : 'RETURN',
            quantityDelta: 1,
            performedBy: processedBy,
            transactionId,
            timestamp: new Date(),
          }],
          { session },
        );

        if (conditionAfter !== item.conditionBefore) {
          await ConditionLogModel.create(
            [{
              logId: newId(),
              itemKind: item.itemKind,
              itemId: item.itemId,
              unitId: item.unitId,
              previousCondition: item.conditionBefore,
              newCondition: conditionAfter,
              notes: input.note,
              recordedBy: processedBy,
              timestamp: new Date(),
            }],
            { session },
          );
        }

        txn.status = 'COMPLETED';
        txn.returnedAt = new Date();
        await BorrowingRepository.save(txn, session);

        record = (
          await ReturnRecordModel.create(
            [{
              returnId: newId(),
              transactionId,
              returnedItems: [{
                itemKind: item.itemKind,
                itemId: item.itemId,
                unitId: item.unitId,
                code: item.code,
                quantity: 1,
                conditionAfter,
                note: input.note,
              }],
              returnedAt: txn.returnedAt,
              processedBy,
              notes: input.notes,
            }],
            { session },
          )
        )[0];

        // Both records changed; the cloud needs the settled transaction too.
        await SyncQueueRepository.enqueue(
          {
            operationId: newId(),
            entityType: 'borrowingTransaction',
            entityId: txn.transactionId,
            operation: 'UPDATE',
            payload: txn.toObject(),
            status: 'PENDING',
            attempts: 0,
          },
          session,
        );
        await SyncQueueRepository.enqueue(
          {
            operationId: newId(),
            entityType: 'returnRecord',
            entityId: record.returnId,
            operation: 'CREATE',
            payload: record.toObject(),
            status: 'PENDING',
            attempts: 0,
          },
          session,
        );
      });

      await AuditService.record({
        actorId: processedBy,
        action: 'RETURN_PROCESS',
        entityType: 'borrowingTransaction',
        entityId: transactionId,
        newValues: { returnId: record.returnId },
      });
      return record;
    } finally {
      await session.endSession();
    }
  },
};
