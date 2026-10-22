import { Schema, model, Document } from 'mongoose';
import { registryUnitSchema, RegistryUnit } from './registryUnit';
import { TRACKING_TYPES, TrackingType } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

export interface ApparatusDoc extends Document, SyncMetaFields {
  apparatusId: string; 
  code: string; 
  categoryId: string;
  category: string; 
  trackingMethod: TrackingType;
  name: string;
  description?: string;
  notes?: string;
  units: RegistryUnit[];
  createdAt: Date;
  updatedAt: Date;
}

const apparatusSchema = new Schema<ApparatusDoc>(
  {
    apparatusId: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    categoryId: { type: String, required: true, index: true },
    category: { type: String, required: true, trim: true, maxlength: 100 },
    trackingMethod: { type: String, enum: TRACKING_TYPES, default: 'INDIVIDUAL', required: true },
    name: { type: String, required: true, trim: true },
    description: String,
    notes: String,
    units: { type: [registryUnitSchema], default: [] },
  },
  { timestamps: true },
);
apparatusSchema.index(
  { 'units.code': 1 },
  { unique: true, partialFilterExpression: { 'units.code': { $exists: true } } },
);
apparatusSchema.index({ 'units.unitId': 1 });
apparatusSchema.index({ categoryId: 1, name: 1 });
apparatusSchema.index({ name: 1 });

apparatusSchema.plugin(syncMetadataPlugin);

export const ApparatusModel = model<ApparatusDoc>('Apparatus', apparatusSchema);
