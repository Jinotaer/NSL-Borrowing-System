import { Schema, model, Document } from 'mongoose';
import { BorrowerSnapshot } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// One borrow action, even when the student borrows a single item. The batch is
// the receipt: it groups the per-item BorrowingTransactions created together.
// Its status is DERIVED from the children on read, never stored here.
export interface BorrowBatchDoc extends Document, SyncMetaFields {
  batchId: string; // BRW-00001
  borrower: BorrowerSnapshot;
  borrowedAt: Date;
  expectedReturnAt: Date; // default due date for every item in the batch
  processedBy: string; // user publicId
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const batchSchema = new Schema<BorrowBatchDoc>(
  {
    batchId: { type: String, required: true, unique: true },
    borrower: {
      borrowerType: { type: String, enum: ['STUDENT', 'FACULTY'], required: true },
      studentId: { type: String, required: true, index: true },
      fullName: { type: String, required: true },
      course: String,
      yearLevel: String,
      college: { type: String, required: true },
      instructor: String,
      department: String,
    },
    borrowedAt: { type: Date, default: Date.now, index: true },
    expectedReturnAt: { type: Date, required: true, index: true },
    processedBy: { type: String, required: true, index: true },
    itemCount: { type: Number, required: true, min: 1 },
  },
  { timestamps: true },
);

batchSchema.plugin(syncMetadataPlugin);

export const BorrowBatchModel = model<BorrowBatchDoc>('BorrowBatch', batchSchema);
