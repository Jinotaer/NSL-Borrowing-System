import { Schema, model, Document } from 'mongoose';
import { registryUnitSchema, RegistryUnit } from './registryUnit';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

export interface EquipmentDoc extends Document, SyncMetaFields {
  equipmentId: string; // UUID
  code: string; 
  name: string;
  categoryId?: string;
  category?: string;
  supplier?: string;
  dateIn?: string;
  description?: string;
  notes?: string;
  units: RegistryUnit[];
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
    categoryId: { type: String, index: true },
    category: { type: String, trim: true, maxlength: 100 },
    supplier: { type: String, trim: true },
    dateIn: { type: String, trim: true },
    description: String,
    notes: String,
    units: { type: [registryUnitSchema], default: [] },
    active: { type: Boolean, default: true, index: true },
    archivedAt: Date,
  },
  { timestamps: true },
);

equipmentSchema.index(
  { 'units.code': 1 },
  { unique: true, partialFilterExpression: { 'units.code': { $exists: true } } },
);

equipmentSchema.index(
  { 'units.serialNumber': 1 },
  { unique: true, partialFilterExpression: { 'units.serialNumber': { $exists: true } } },
);
equipmentSchema.index({ 'units.unitId': 1 });
equipmentSchema.index({ active: 1, name: 1 });

equipmentSchema.plugin(syncMetadataPlugin);

export const EquipmentModel = model<EquipmentDoc>('Equipment', equipmentSchema);
