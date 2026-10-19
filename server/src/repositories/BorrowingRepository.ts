import { ClientSession } from 'mongoose';
import { BorrowingTransactionModel } from '../models/BorrowingTransaction';

export const BorrowingRepository = {
  create(data: Record<string, unknown>, session?: ClientSession) {
    return BorrowingTransactionModel.create([{ ...data }], { session }).then((r) => r[0]);
  },
  findByTransactionId(transactionId: string, session?: ClientSession) {
    return BorrowingTransactionModel.findOne({ transactionId }).session(session || null).exec();
  },
  // Overdue is DERIVED, never stored: outstanding items + past expectedReturnAt.
  findOverdue(now = new Date(), limit = 100) {
    return BorrowingTransactionModel.find({
      status: { $in: ['ACTIVE', 'PARTIALLY_RETURNED'] },
      expectedReturnAt: { $lt: now },
    })
      .sort({ expectedReturnAt: 1 })
      .limit(limit)
      .exec();
  },
  findActive(limit = 100) {
    return BorrowingTransactionModel.find({ status: { $in: ['ACTIVE', 'PARTIALLY_RETURNED'] } })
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
