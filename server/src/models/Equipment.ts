import { Schema, model, Document } from 'mongoose';
import { registryUnitSchema, RegistryUnit } from './registryUnit';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// Laboratory EQUIPMENT CATALOG: a named batch of identical instruments and
// machines — microscopes, centrifuges, micropipettes, analytical balances.
//
// A catalog record holds the NAME. The physical items are its `units`, each with
// its own code (EQ-####), serial number, status and barcode label. Staff register the
// catalog once, then add units to it as stock arrives. `status`/`condition`
// deliberately do NOT exist here: they belong to a unit, and the catalog only
// reports a rollup across its units. `category` was removed.
export interface EquipmentDoc extends Document, SyncMetaFields {
  equipmentId: string; // UUID
  code: string; // EQG-0001, auto-generated, unique; identifies the batch, not an item
  name: string;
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
    description: String,
    notes: String,
    units: { type: [registryUnitSchema], default: [] },
    active: { type: Boolean, default: true, index: true },
    archivedAt: Date,
  },
  { timestamps: true },
);

// Multikey index so a scan/label lookup for a unit code stays a single indexed
// query — BarcodeService resolves one unit out of the whole registry by `units.code`.
// Partial + unique, so two catalogs can never mint the same barcode while a catalog
// with no units yet (empty array) is still allowed: a plain unique multikey index
// indexes an empty array as `null` and would permit only ONE empty catalog.
equipmentSchema.index(
  { 'units.code': 1 },
  { unique: true, partialFilterExpression: { 'units.code': { $exists: true } } },
);
// Every equipment item carries a serial number, and the same instrument cannot
// appear twice. Partial so legacy units minted before serials were collected —
// and catalogs with no units — do not put a null/absent key in the index.
equipmentSchema.index(
  { 'units.serialNumber': 1 },
  { unique: true, partialFilterExpression: { 'units.serialNumber': { $exists: true } } },
);
equipmentSchema.index({ 'units.unitId': 1 });
equipmentSchema.index({ active: 1, name: 1 });

equipmentSchema.plugin(syncMetadataPlugin);

export const EquipmentModel = model<EquipmentDoc>('Equipment', equipmentSchema);
