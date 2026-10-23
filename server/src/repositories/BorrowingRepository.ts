import { ClientSession } from 'mongoose';
import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { BorrowBatchModel } from '../models/BorrowBatch';

export const BorrowingRepository = {
  create(data: Record<string, unknown>, session?: ClientSession) {
    return BorrowingTransactionModel.create([{ ...data }], { session }).then((r) => r[0]);
  },
  createBatch(data: Record<string, unknown>, session?: ClientSession) {
    return BorrowBatchModel.create([{ ...data }], { session }).then((r) => r[0]);
  },
  findByTransactionId(transactionId: string, session?: ClientSession) {
    return BorrowingTransactionModel.findOne({ transactionId }).session(session || null).exec();
  },
  // Return-desk lookup. Equipment has at most one active loan per unit; an
  // apparatus group can be split across several borrowers, so return every
  // active loan newest-first and let the desk choose which one is coming back.
  findActiveByUnit(unitId: string) {
    return BorrowingTransactionModel.find({ 'item.unitId': unitId, status: 'ACTIVE' })
      .sort({ borrowedAt: -1, createdAt: -1 })
      .exec();
  },
  // Fallback for an already-returned item: newest record for the unit, whatever
  // its status, so the desk can show the previous TXN instead of "no record".
  findLatestByUnit(unitId: string) {
    return BorrowingTransactionModel.findOne({ 'item.unitId': unitId })
      .sort({ borrowedAt: -1, createdAt: -1 })
      .exec();
  },
  findBatch(batchId: string, session?: ClientSession) {
    return BorrowBatchModel.findOne({ batchId }).session(session || null).exec();
  },
  // Children of a batch, oldest first, so the receipt keeps the order in which
  // staff scanned the items.
  findByBatchId(batchId: string) {
    return BorrowingTransactionModel.find({ batchId }).sort({ borrowedAt: 1, createdAt: 1 }).exec();
  },
  // Overdue is DERIVED, never stored: an ACTIVE item + past expectedReturnAt.
  findOverdue(now = new Date(), limit = 100) {
    return BorrowingTransactionModel.find({
      status: 'ACTIVE',
      expectedReturnAt: { $lt: now },
    })
      .sort({ expectedReturnAt: 1 })
      .limit(limit)
      .exec();
  },
  findActive(limit = 100) {
    return BorrowingTransactionModel.find({ status: 'ACTIVE' })
      .sort({ borrowedAt: -1 })
      .limit(limit)
      .exec();
  },
  findReturned(limit = 100) {
    return BorrowingTransactionModel.find({ status: 'COMPLETED' })
      .sort({ returnedAt: -1, updatedAt: -1 })
      .limit(limit)
      .exec();
  },
  save(doc: any, session?: ClientSession) {
    return doc.save({ session });
  },
};
