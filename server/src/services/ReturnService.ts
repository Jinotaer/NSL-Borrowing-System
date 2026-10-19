import mongoose from 'mongoose';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, ItemKind } from '../utils/ids';
import { ReturnRecordModel } from '../models/ReturnRecord';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ConditionLogModel } from '../models/ConditionLog';
import { IdCustodyModel } from '../models/IdCustody';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AuditService } from './AuditService';

interface ReturnInput {
  items: { itemKind: ItemKind; itemId: string; unitId: string; quantity: number; conditionAfter?: any; note?: string }[];
  idReturned?: boolean;
  notes?: string;
}

// Mirror of BorrowingService: the release is dispatched on itemKind so both
// registries come back to AVAILABLE (or DAMAGED/LOST) inside the same transaction.
export const ReturnService = {
  async processReturn(transactionId: string, input: ReturnInput, processedBy: string) {
    const session = await mongoose.startSession();
    try {
      let record: any;
      await session.withTransaction(async () => {
        // Read on the caller's session: a return must judge outstanding
        // quantities from the same snapshot it later writes, otherwise two
        // returns can each read the old document and the last save wins.
        const txn: any = await BorrowingRepository.findByTransactionId(transactionId, session);
        if (!txn) throw new NotFoundError(ErrorCodes.TRANSACTION_NOT_FOUND, 'Transaction not found');
        if (txn.status === 'COMPLETED' || txn.status === 'CANCELLED') {
          throw new ValidationError(`Transaction is already ${txn.status}`);
        }

        const returnedLines: any[] = [];

        for (const r of input.items) {
          // Match on unitId as well: a catalog can lend out several of its
          // units on one transaction, and each returns independently.
          const line = txn.items.find(
            (i: any) => i.itemKind === r.itemKind && i.itemId === r.itemId && i.unitId === r.unitId,
          );
          if (!line) throw new NotFoundError(ErrorCodes.TRANSACTION_NOT_FOUND, 'Item not part of this transaction');

          const outstanding = line.quantity - (line.returnedQuantity || 0);
          if (r.quantity > outstanding) {
            throw new AppError(
              ErrorCodes.RETURN_EXCEEDS_BORROWED,
              `Return qty ${r.quantity} exceeds outstanding ${outstanding}`,
              400,
            );
          }
          line.returnedQuantity = (line.returnedQuantity || 0) + r.quantity;

          // Post-return condition decides both the new status and the condition.
          const conditionAfter = r.conditionAfter || 'GOOD';
          const to = conditionAfter === 'DAMAGED' ? 'DAMAGED' : conditionAfter === 'MISSING' ? 'LOST' : 'AVAILABLE';

          const released = r.itemKind === 'EQUIPMENT'
            ? await EquipmentRepository.releaseUnitTo(
                r.itemId, r.unitId, to as any, conditionAfter, session,
              )
            : await ApparatusRepository.releaseUnitTo(
                r.itemId, r.unitId, to as any, conditionAfter, session,
              );
          if (!released) {
            // Never complete the transaction while the physical item is still
            // marked BORROWED: a silently missed update leaves the inventory
            // lying about where the item is.
            throw new NotFoundError(
              ErrorCodes.NOT_FOUND,
              `${line.code} no longer exists in its catalog — the return was not recorded`,
            );
          }

          await InventoryMovementModel.create(
            [{
              movementId: newId(),
              itemKind: r.itemKind,
              itemId: r.itemId,
              unitId: r.unitId,
              type:
                r.conditionAfter === 'DAMAGED'
                  ? 'DAMAGED'
                  : r.conditionAfter === 'MISSING'
                  ? 'LOST'
                  : 'RETURN',
              quantityDelta: 1,
              performedBy: processedBy,
              transactionId,
              timestamp: new Date(),
            }],
            { session },
          );

          if (r.conditionAfter && r.conditionAfter !== line.conditionBefore) {
            await ConditionLogModel.create(
              [{
                logId: newId(),
                itemKind: r.itemKind,
                itemId: r.itemId,
                unitId: r.unitId,
                previousCondition: line.conditionBefore,
                newCondition: r.conditionAfter,
                notes: r.note,
                recordedBy: processedBy,
                timestamp: new Date(),
              }],
              { session },
            );
          }

          returnedLines.push({
            itemKind: r.itemKind,
            itemId: r.itemId,
            unitId: r.unitId,
            code: line.code,
            quantity: r.quantity,
            conditionAfter: r.conditionAfter || 'GOOD',
            note: r.note,
          });
        }

        const totalOutstanding = txn.items.reduce(
          (s: number, i: any) => s + (i.quantity - i.returnedQuantity),
          0,
        );
        const totalBorrowed = txn.items.reduce((s: number, i: any) => s + i.quantity, 0);
        const totalReturned = totalBorrowed - totalOutstanding;
        txn.status =
          totalOutstanding === 0
            ? 'COMPLETED'
            : totalReturned > 0
            ? 'PARTIALLY_RETURNED'
            : 'ACTIVE';
        if (txn.status === 'COMPLETED') txn.returnedAt = new Date();
        await BorrowingRepository.save(txn, session);

        record = (
          await ReturnRecordModel.create(
            [{
              returnId: newId(),
              transactionId,
              returnedItems: returnedLines,
              returnedAt: new Date(),
              processedBy,
              idReturned: input.idReturned,
              notes: input.notes,
            }],
            { session },
          )
        )[0];

        if (input.idReturned) {
          await IdCustodyModel.findOneAndUpdate(
            { transactionId },
            { returned: true, returnedAt: new Date() },
            { session },
          );
        }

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