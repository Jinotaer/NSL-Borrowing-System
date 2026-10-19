import { Schema, model, Document } from 'mongoose';
import { BorrowerSnapshot, TxnStatus, Condition } from '../types/domain';

// A borrow line points at ONE physical unit. `itemId` is the catalog record
// (equipmentId or apparatusId) so history groups by what was borrowed; `unitId`
// identifies which specific item is out. Both registries are borrowable, so the
// line is tagged with itemKind and carries a snapshot of the unit's own code.
export interface BorrowingItem {
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string; // catalog record this unit belongs to
  unitId: string; // the exact physical item
  code: string; // snapshot of the UNIT code at borrow time (EQ-0001)
  catalogCode: string; // snapshot of the catalog code (EQG-0001), for the receipt
  name: string; // snapshot, so history survives later renames
  quantity: number; // always 1 (one physical item per line)
  conditionBefore: Condition;
  notes?: string;
  returnedQuantity: number; // runs 0 -> quantity across partial returns
}

export interface BorrowingTransactionDoc extends Document {
  transactionId: string; // UUID
  borrower: BorrowerSnapshot;
  items: BorrowingItem[];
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
    quantity: { type: Number, required: true, min: 1 },
    conditionBefore: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'], default: 'GOOD' },
    notes: String,
    returnedQuantity: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const txnSchema = new Schema<BorrowingTransactionDoc>(
  {
    transactionId: { type: String, required: true, unique: true },
    borrower: {
      borrowerType: { type: String, enum: ['STUDENT', 'FACULTY'], required: true },
      studentId: { type: String, required: true, index: true },
      fullName: { type: String, required: true },
      course: String,
      yearLevel: String,
      college: { type: String, required: true },
      instructor: String,
    },
    items: { type: [itemSchema], validate: [(v: unknown[]) => v.length > 0, 'At least one item required'] },
    borrowedAt: { type: Date, default: Date.now, index: true },
    expectedReturnAt: { type: Date, required: true, index: true },
    returnedAt: Date,
    status: {
      type: String,
      enum: ['ACTIVE', 'PARTIALLY_RETURNED', 'COMPLETED', 'CANCELLED'],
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
// above already create their indexes — do not redeclare them here.
txnSchema.index({ status: 1, expectedReturnAt: 1 });

export const BorrowingTransactionModel = model<BorrowingTransactionDoc>(
  'BorrowingTransaction',
  txnSchema,
);
