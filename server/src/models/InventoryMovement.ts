import { Schema, model, Document } from 'mongoose';
import { MovementType } from '../types/domain';
import { QuantityBucket } from './apparatusGroup';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

/**
 * Every quantity transition writes a movement. Borrow/return records explain
 * which bucket moved to which, so the semester report can replay the group's
 * balance at any date instead of guessing from the current count.
 */
export interface InventoryMovementDoc extends Document, SyncMetaFields {
  movementId: string;
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string; // catalog record
  unitId: string; // equipment unit, or the apparatus groupId
  type: MovementType;
  quantity: number; // number of physical items involved (equipment is always 1)
  quantityDelta: number; // +in / -out of usable or on-hand stock
  fromBucket?: QuantityBucket;
  toBucket?: QuantityBucket;
  balanceAfter?: number; // legacy bulk field, kept for stored-record compat
  transactionId?: string;
  reason?: string;
  performedBy: string;
  timestamp: Date;
}

const schema = new Schema<InventoryMovementDoc>(
  {
    movementId: { type: String, required: true, unique: true },
    itemKind: { type: String, enum: ['EQUIPMENT', 'APPARATUS'], required: true },
    itemId: { type: String, required: true, index: true },
    unitId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ['INITIAL_STOCK', 'BORROW', 'RETURN', 'DAMAGED', 'LOST', 'ADJUSTMENT', 'RETIRED'],
      required: true,
    },
    quantity: { type: Number, default: 1, min: 1 },
    quantityDelta: { type: Number, required: true },
    fromBucket: {
      type: String,
      enum: ['pending', 'available', 'borrowed', 'damaged', 'maintenance', 'missing', 'retired'],
    },
    toBucket: {
      type: String,
      enum: ['pending', 'available', 'borrowed', 'damaged', 'maintenance', 'missing', 'retired'],
    },
    balanceAfter: Number,
    transactionId: { type: String, index: true, sparse: true },
    reason: String,
    performedBy: { type: String, required: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

schema.index({ itemId: 1, timestamp: -1 });
schema.index({ unitId: 1, timestamp: -1 });
schema.plugin(syncMetadataPlugin);

export const InventoryMovementModel = model<InventoryMovementDoc>('InventoryMovement', schema);
