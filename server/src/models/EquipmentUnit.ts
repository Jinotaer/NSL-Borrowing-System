import { Schema, model, Document } from 'mongoose';
import { UnitStatus, Condition } from '../types/domain';

export interface EquipmentUnitDoc extends Document {
  unitId: string; // UUID
  equipmentId: string; // FK -> Equipment.equipmentId
  qrCode: string; // LT-UNIT-XXXXXX unique
  serialNumber?: string;
  status: UnitStatus;
  condition: Condition;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const unitSchema = new Schema<EquipmentUnitDoc>(
  {
    unitId: { type: String, required: true, unique: true },
    equipmentId: { type: String, required: true, index: true },
    qrCode: { type: String, required: true, unique: true },
    serialNumber: { type: String, sparse: true, trim: true },
    status: {
      type: String,
      enum: ['AVAILABLE', 'BORROWED', 'MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED'],
      default: 'AVAILABLE',
      index: true,
    },
    condition: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'], default: 'GOOD' },
    notes: String,
  },
  { timestamps: true },
);

// unique:true on qrCode above already creates the unique index — do not add another.
unitSchema.index({ equipmentId: 1, status: 1 });

export const EquipmentUnitModel = model<EquipmentUnitDoc>('EquipmentUnit', unitSchema);
