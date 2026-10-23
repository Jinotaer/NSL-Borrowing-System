import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId } from '../utils/ids';
import { ReturnRecordModel } from '../models/ReturnRecord';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ConditionLogModel } from '../models/ConditionLog';
import { Condition } from '../types/domain';
import { AuditService } from './AuditService';
import { QuantityBucket } from '../models/apparatusGroup';

interface ReturnInput {
  quantity?: number;
  conditionAfter?: Condition;
  note?: string;
  notes?: string;
}

function conditionBucket(condition: Condition): QuantityBucket {
  if (condition === 'DAMAGED') return 'damaged';
  if (condition === 'MISSING') return 'missing';
  return 'available';
}

// Equipment returns one unit; apparatus can return part of a group transaction.
// Bucket movement, transaction quantity, condition log and movement ledger all
// change inside the same transaction as the return record.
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
        const borrowed = item.quantity ?? 1;
        const alreadyReturned = item.returnedQuantity ?? 0;
        const remaining = Math.max(0, borrowed - alreadyReturned);
        if (remaining === 0) {
          throw new ValidationError('This transaction has no outstanding items');
        }
        const quantity = Number(input.quantity ?? remaining);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > remaining) {
          throw new ValidationError(`Quantity must be a whole number from 1 to ${remaining}`);
        }
        if (item.itemKind === 'EQUIPMENT' && quantity !== 1) {
          throw new ValidationError('Equipment is returned one item at a time');
        }

        const conditionAfter: Condition = input.conditionAfter || 'GOOD';
        const to = conditionBucket(conditionAfter);
        const now = new Date();

        if (item.itemKind === 'EQUIPMENT') {
          const status =
            conditionAfter === 'DAMAGED'
              ? 'DAMAGED'
              : conditionAfter === 'MISSING'
              ? 'LOST'
              : 'AVAILABLE';
          const released = await EquipmentRepository.releaseUnitTo(
            item.itemId,
            item.unitId,
            status as any,
            conditionAfter,
            session,
          );
          if (!released) {
            throw new NotFoundError(
              ErrorCodes.NOT_FOUND,
              `${item.code} no longer exists in its catalog -- the return was not recorded`,
            );
          }
        } else {
          const released = await ApparatusRepository.releaseGroupQuantity(
            item.itemId,
            item.unitId,
            quantity,
            to,
            session,
          );
          if (!released) {
            throw new AppError(
              ErrorCodes.EQUIPMENT_UNAVAILABLE,
              `${item.code} does not have ${quantity} borrowed -- the return was not recorded`,
              409,
            );
          }
        }

        const returningAll = alreadyReturned + quantity >= borrowed;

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
            quantity,
            quantityDelta:
              to === 'missing' ? -quantity : to === 'available' ? quantity : 0,
            fromBucket: 'borrowed',
            toBucket: to,
            performedBy: processedBy,
            transactionId,
            timestamp: now,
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
              quantity,
              notes: input.note,
              recordedBy: processedBy,
              timestamp: now,
            }],
            { session },
          );
        }

        item.returnedQuantity = alreadyReturned + quantity;
        txn.item = item;
        if (returningAll) {
          txn.status = 'COMPLETED';
          txn.returnedAt = now;
        }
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
                quantity,
                conditionAfter,
                note: input.note,
              }],
              returnedAt: now,
              processedBy,
              notes: input.notes,
            }],
            { session },
          )
        )[0];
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
