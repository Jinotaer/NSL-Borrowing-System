import { Schema, model, Document } from 'mongoose';
import { registryUnitSchema, RegistryUnit } from './registryUnit';
import { TRACKING_TYPES, TrackingType } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// Laboratory APPARATUS CATALOG: a named batch of identical containers and tools —
// beakers, test tubes, flasks, graduated cylinders.
//
// A peer of Equipment, not a child: apparatus stands on its own in the registry.
// Like Equipment it holds the NAME, and its `units` are the physical items (each
// with its own APP-#### code, status and barcode label). Apparatus has no serial
// number. It is retired per unit via status; the catalog itself is never archived.
//
// `categoryId` is the authority and must resolve to a live ApparatusCategory row;
// `category` is a name snapshot kept beside it so listing and searching stay a
// single query. Equipment has no category and never points at this collection.
export interface ApparatusDoc extends Document, SyncMetaFields {
  apparatusId: string; // UUID
  code: string; // APPG-0001, auto-generated, unique; identifies the batch, not an item
  categoryId: string;
  category: string; // name snapshot of categoryId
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

// Multikey index: BarcodeService resolves one unit out of the whole registry by code.
// Partial + unique, so two catalogs can never share a label while any number of
// catalogs can sit at zero units — a plain unique multikey index treats an empty
// `units` array as a single `null` key, so the second empty catalog was rejected.
apparatusSchema.index(
  { 'units.code': 1 },
  { unique: true, partialFilterExpression: { 'units.code': { $exists: true } } },
);
apparatusSchema.index({ 'units.unitId': 1 });
apparatusSchema.index({ categoryId: 1, name: 1 });
apparatusSchema.index({ name: 1 });

apparatusSchema.plugin(syncMetadataPlugin);

export const ApparatusModel = model<ApparatusDoc>('Apparatus', apparatusSchema);
