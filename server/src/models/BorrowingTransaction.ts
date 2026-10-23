import { Schema, model, Document } from 'mongoose';
import { BorrowerSnapshot, TxnStatus, Condition } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// One transaction is one lendable item. Equipment quantity is always 1; an
// apparatus transaction carries the number of pieces taken from the group and
// tracks how many have come back, so partial returns stay on the same TXN.
// `itemId` is the catalog record (equipmentId or apparatusId); `unitId` is the
// equipment unit or the apparatus groupId.
export interface BorrowingItem {
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string; // catalog record this item belongs to
  unitId: string; // equipment unitId, or apparatus groupId
  code: string; // snapshot of the item/group code at borrow time
  catalogCode: string; // snapshot of the catalog code (EQG-0001), for the receipt
  name: string; // snapshot, so history survives later renames
  quantity: number; // equipment is always 1; apparatus may be 1-500
  returnedQuantity: number; // how many of `quantity` have been returned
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
    quantity: { type: Number, default: 1, min: 1 },
    returnedQuantity: { type: Number, default: 0, min: 0 },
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
      department: String,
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
