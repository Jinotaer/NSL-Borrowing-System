import { Schema, model, Document } from 'mongoose';
import { BorrowerSnapshot, TxnStatus, Condition } from '../types/domain';

export interface BorrowingItem {
  equipmentId: string;
  unitId?: string; // INDIVIDUAL only
  qrCode?: string;
  quantity: number; // always 1 (one QR-tracked unit per line)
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
    equipmentId: { type: String, required: true },
    unitId: String,
    qrCode: String,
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
      fullName: { type: String, required: true },
      institutionalIdNumber: { type: String, required: true, index: true },
      courseOrProgram: String,
      department: { type: String, required: true },
      contactInfo: String,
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

// transactionId (unique:true) and borrower.institutionalIdNumber (index:true)
// above already create their indexes — do not redeclare them here.
txnSchema.index({ status: 1, expectedReturnAt: 1 });

export const BorrowingTransactionModel = model<BorrowingTransactionDoc>(
  'BorrowingTransaction',
  txnSchema,
);
