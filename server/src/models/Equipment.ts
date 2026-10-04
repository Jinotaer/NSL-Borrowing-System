import { Schema, model, Document } from 'mongoose';
import { TrackingType } from '../types/domain';

export interface EquipmentDoc extends Document {
  equipmentId: string; // UUID
  code: string; // human code e.g. MIC-001, unique
  name: string;
  description?: string;
  category: string;
  trackingType: TrackingType;
  totalQuantity: number; // kept for stored-record compat; always 0 (individual units carry availability)
  unitCount?: number; // INDIVIDUAL: number of units ever created
  active: boolean;
  archivedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const equipmentSchema = new Schema<EquipmentDoc>(
  {
    equipmentId: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: String,
    category: { type: String, required: true, index: true },
    trackingType: { type: String, enum: ['INDIVIDUAL'], required: true },
    totalQuantity: { type: Number, required: true, min: 0, default: 0 },
    unitCount: { type: Number, default: 0 },
    active: { type: Boolean, default: true, index: true },
    archivedAt: Date,
  },
  { timestamps: true },
);

// unique:true on code above already creates the unique index — do not add another.
equipmentSchema.index({ active: 1, category: 1 });

export const EquipmentModel = model<EquipmentDoc>('Equipment', equipmentSchema);
