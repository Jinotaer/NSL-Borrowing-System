import { Schema, model, Document } from 'mongoose';
import { MovementType } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// Every borrow/return MUST write a movement. Status is never edited directly.
export interface InventoryMovementDoc extends Document, SyncMetaFields {
  movementId: string;
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string; // catalog record
  unitId: string; // the exact physical item that moved
  type: MovementType;
  quantityDelta: number; // +in / -out (one physical item per record: -1 / +1)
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
    quantityDelta: { type: Number, required: true },
    balanceAfter: Number,
    transactionId: { type: String, index: true, sparse: true },
    reason: String,
    performedBy: { type: String, required: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

schema.index({ itemId: 1, timestamp: -1 });
schema.plugin(syncMetadataPlugin);

export const InventoryMovementModel = model<InventoryMovementDoc>('InventoryMovement', schema);