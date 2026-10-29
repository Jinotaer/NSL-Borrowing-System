import { Schema, model, Document } from 'mongoose';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

/**
 * A consumable chemical. Stock is one pooled quantity in thousandths of the
 * base unit: a bottle count is an input convenience, not a stock bucket. The
 * barcode belongs to the chemical, so the same label is scanned every time.
 */
export type ChemicalForm = 'LIQUID' | 'POWDER';
export type ChemicalUnit = 'ML' | 'G';

export interface ChemicalDoc extends Document, SyncMetaFields {
  chemicalId: string; // UUID
  code: string; // CHM-0001
  name: string;
  specification?: string;
  form: ChemicalForm;
  unit: ChemicalUnit;
  packageLabel: string; // Bottle, pack, jar, sachet...
  packageSizeMilli: number; // thousandths of mL/g per package
  remainingMilli: number; // thousandths currently on hand
  casNumber?: string;
  supplier?: string;
  dateIn?: string;
  expirationDate?: string;
  location?: string;
  notes?: string;
  active: boolean;
  archivedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const chemicalSchema = new Schema<ChemicalDoc>(
  {
    chemicalId: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, index: true },
    specification: { type: String, trim: true },
    form: { type: String, enum: ['LIQUID', 'POWDER'], required: true },
    unit: { type: String, enum: ['ML', 'G'], required: true },
    packageLabel: { type: String, required: true, trim: true },
    packageSizeMilli: { type: Number, required: true, min: 1 },
    remainingMilli: { type: Number, required: true, min: 0, default: 0 },
    casNumber: { type: String, trim: true },
    supplier: { type: String, trim: true },
    dateIn: { type: String, trim: true },
    expirationDate: { type: String, trim: true },
    location: { type: String, trim: true },
    notes: { type: String, trim: true },
    active: { type: Boolean, default: true, index: true },
    archivedAt: Date,
  },
  { timestamps: true },
);

chemicalSchema.plugin(syncMetadataPlugin);

export const ChemicalModel = model<ChemicalDoc>('Chemical', chemicalSchema);
