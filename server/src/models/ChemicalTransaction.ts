import { Schema, model, Document } from 'mongoose';
import { BorrowerSnapshot } from '../types/domain';
import { ChemicalForm, ChemicalUnit } from './Chemical';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

/**
 * The chemical ledger. A USE document is one receipt and may carry several
 * chemicals; RECEIVE and ADJUST are single-line stock corrections. Amounts and
 * balances are thousandths of the line's base unit.
 */
export type ChemicalTxnType = 'USE' | 'RECEIVE' | 'ADJUST';
export type ChemicalDirection = 'IN' | 'OUT';

export interface ChemicalTxnLine {
  chemicalId: string;
  code: string;
  name: string;
  form: ChemicalForm;
  unit: ChemicalUnit;
  amountMilli: number;
  direction: ChemicalDirection;
  balanceBeforeMilli: number;
  balanceAfterMilli: number;
}

export interface ChemicalTransactionDoc extends Document, SyncMetaFields {
  transactionId: string; // CHT-00001
  type: ChemicalTxnType;
  borrower?: BorrowerSnapshot;
  purpose?: string;
  reason?: string;
  notes?: string;
  lines: ChemicalTxnLine[];
  processedBy: string; // user publicId
  timestamp: Date;
  createdAt: Date;
  updatedAt: Date;
}

const lineSchema = new Schema<ChemicalTxnLine>(
  {
    chemicalId: { type: String, required: true, index: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    form: { type: String, enum: ['LIQUID', 'POWDER'], required: true },
    unit: { type: String, enum: ['ML', 'G'], required: true },
    amountMilli: { type: Number, required: true, min: 1 },
    direction: { type: String, enum: ['IN', 'OUT'], required: true },
    balanceBeforeMilli: { type: Number, required: true, min: 0 },
    balanceAfterMilli: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const transactionSchema = new Schema<ChemicalTransactionDoc>(
  {
    transactionId: { type: String, required: true, unique: true },
    type: { type: String, enum: ['USE', 'RECEIVE', 'ADJUST'], required: true, index: true },
    borrower: {
      borrowerType: { type: String, enum: ['STUDENT', 'FACULTY'], required: false },
      studentId: { type: String, index: true },
      fullName: String,
      course: String,
      yearLevel: String,
      college: String,
      instructor: String,
      department: String,
    },
    purpose: { type: String, trim: true },
    reason: { type: String, trim: true },
    notes: { type: String, trim: true },
    lines: { type: [lineSchema], default: [] },
    processedBy: { type: String, required: true, index: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true },
);

transactionSchema.index({ type: 1, timestamp: -1 });
transactionSchema.plugin(syncMetadataPlugin);

export const ChemicalTransactionModel = model<ChemicalTransactionDoc>(
  'ChemicalTransaction',
  transactionSchema,
);
