import { Schema, model, Document } from 'mongoose';
import { BorrowerSnapshot, TxnStatus, Condition } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// ONE transaction is ONE physical unit. Staff return it as a single action;
// the borrow action that produced it is a BorrowBatch, which groups these.
// `itemId` is the catalog record (equipmentId or apparatusId) so history groups
// by what was borrowed; `unitId` identifies the exact item that is out.
export interface BorrowingItem {
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string; // catalog record this unit belongs to
  unitId: string; // the exact physical item
  code: string; // snapshot of the UNIT code at borrow time (EQ-0001)
  catalogCode: string; // snapshot of the catalog code (EQG-0001), for the receipt
  name: string; // snapshot, so history survives later renames
  conditionBefore: Condition;
  notes?: string;
}

export interface BorrowingTransactionDoc extends Document, SyncMetaFields {
  transactionId: string; // TXN-00001
  batchId: string; // BRW-00001
  borrower: BorrowerSnapshot;
  item: BorrowingItem;
  borrowedAt: Date;
  expectedReturnAt: Date;
  returnedAt?: Date;
  status: TxnStatus;
  processedBy: string; // user publicId
  cancelledAt?: Date;
  cancelReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const itemSchema = new Schema<BorrowingItem>(
  {
    itemKind: { type: String, enum: ['EQUIPMENT', 'APPARATUS'], required: true },
    itemId: { type: String, required: true, index: true },
    unitId: { type: String, required: true, index: true },
    code: { type: String, required: true },
    catalogCode: { type: String, required: true },
    name: { type: String, required: true },
    conditionBefore: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'], default: 'GOOD' },
    notes: String,
  },
  { _id: false },
);

const txnSchema = new Schema<BorrowingTransactionDoc>(
  {
    transactionId: { type: String, required: true, unique: true },
    batchId: { type: String, required: true, index: true },
    borrower: {
      borrowerType: { type: String, enum: ['STUDENT', 'FACULTY'], required: true },
      studentId: { type: String, required: true, index: true },
      fullName: { type: String, required: true },
      course: String,
      yearLevel: String,
      college: { type: String, required: true },
      instructor: String,
    },
    item: { type: itemSchema, required: true },
    borrowedAt: { type: Date, default: Date.now, index: true },
    expectedReturnAt: { type: Date, required: true, index: true },
    returnedAt: Date,
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
      default: 'ACTIVE',
      index: true,
    },
    processedBy: { type: String, required: true, index: true },
    cancelledAt: Date,
    cancelReason: String,
  },
  { timestamps: true },
);

// transactionId (unique:true) and borrower.studentId (index:true)
// above already create their indexes -- do not redeclare them here.
txnSchema.index({ status: 1, expectedReturnAt: 1 });
txnSchema.index({ batchId: 1, borrowedAt: 1 });
txnSchema.plugin(syncMetadataPlugin);

export const BorrowingTransactionModel = model<BorrowingTransactionDoc>(
  'BorrowingTransaction',
  txnSchema,
);
