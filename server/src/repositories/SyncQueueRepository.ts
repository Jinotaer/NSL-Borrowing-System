import { SyncQueueModel } from '../models/SyncQueue';
import { SyncOpStatus } from '../types/domain';

export const SyncQueueRepository = {
  enqueue(data: Record<string, unknown>) {
    return SyncQueueModel.create(data);
  },
  claimDue(limit = 20) {
    const now = new Date();
    return SyncQueueModel.find({
      status: { $in: ['PENDING', 'FAILED'] },
      $or: [{ nextRetryAt: { $exists: false } }, { nextRetryAt: { $lte: now } }],
    })
      .sort({ createdAt: 1 })
      .limit(limit)
      .exec();
  },
  markStatus(operationId: string, patch: Record<string, unknown>) {
    return SyncQueueModel.findOneAndUpdate({ operationId }, patch, { new: true }).exec();
  },
  countByStatus(status: SyncOpStatus) {
    return SyncQueueModel.countDocuments({ status }).exec();
  },
};
