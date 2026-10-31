import { Schema, model, Document } from 'mongoose';
import { apparatusGroupSchema, ApparatusGroup } from './apparatusGroup';
import { TRACKING_TYPES, TrackingType } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

/**
 * An apparatus catalog owns exactly ONE embedded group. The group is the thing
 * staff label, scan and lend: a catalog of 30 beakers has one barcode
 * (CA-0001) and a quantity balance, not 30 barcodes.
 */
export interface ApparatusDoc extends Document, SyncMetaFields {
  apparatusId: string;
  code: string;
  categoryId: string;
  category: string;
  trackingMethod: TrackingType;
  name: string;
  description?: string;
  unitLabel?: string;
  supplier?: string;
  dateIn?: string;
  /** Single-use stock: consumed, never borrowed or returned. */
  disposable?: boolean;
  group: ApparatusGroup;
  createdAt: Date;
  updatedAt: Date;
}

const apparatusSchema = new Schema<ApparatusDoc>(
  {
    apparatusId: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    categoryId: { type: String, required: true, index: true },
    category: { type: String, required: true, trim: true, maxlength: 100 },
    trackingMethod: { type: String, enum: TRACKING_TYPES, default: 'QUANTITY', required: true },
    name: { type: String, required: true, trim: true },
    description: String,
    unitLabel: { type: String, trim: true, default: 'pieces' },
    supplier: { type: String, trim: true },
    dateIn: { type: String, trim: true },
    disposable: { type: Boolean, default: false },
    group: { type: apparatusGroupSchema, required: true },
  },
  { timestamps: true },
);
apparatusSchema.index({ 'group.code': 1 }, { unique: true });
apparatusSchema.index({ 'group.groupId': 1 }, { unique: true });
apparatusSchema.index({ categoryId: 1, name: 1 });
apparatusSchema.index({ name: 1 });

apparatusSchema.plugin(syncMetadataPlugin);

export const ApparatusModel = model<ApparatusDoc>('Apparatus', apparatusSchema);
