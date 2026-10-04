import { Schema, model, Document } from 'mongoose';
import { MovementType } from '../types/domain';

// Every borrow/return MUST write a movement. Unit status is never edited directly.
export interface InventoryMovementDoc extends Document {
  movementId: string;
  equipmentId: string;
  unitId?: string;
  type: MovementType;
  quantityDelta: number; // +in / -out (individual units: -1 / +1)
  balanceAfter?: number; // legacy bulk field, kept for stored-record compat
  transactionId?: string;
  reason?: string;
  performedBy: string;
  timestamp: Date;
}

const schema = new Schema<InventoryMovementDoc>(
  {
    movementId: { type: String, required: true, unique: true },
    equipmentId: { type: String, required: true, index: true },
    unitId: { type: String, index: true, sparse: true },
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

schema.index({ equipmentId: 1, timestamp: -1 });

export const InventoryMovementModel = model<InventoryMovementDoc>('InventoryMovement', schema);
