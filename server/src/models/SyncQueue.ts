import { Schema, model, Document } from 'mongoose';
import { SyncOpStatus } from '../types/domain';

// Offline-first outbox. Every mutation that must reach Atlas enqueues one row
// with a UUID operationId used as the cloud idempotency key.
export interface SyncQueueDoc extends Document {
  operationId: string; // idempotency key, UUID
  entityType: string; // e.g. borrowingTransaction
  entityId: string;
  operation: 'CREATE' | 'UPDATE' | 'ADD_UNITS' | 'ARCHIVE';
  payload: unknown;
  status: SyncOpStatus;
  attempts: number;
  nextRetryAt?: Date;
  lastAttemptAt?: Date;
  lastError?: string;
  createdAt: Date;
  processedAt?: Date;
}

const schema = new Schema<SyncQueueDoc>(
  {
    operationId: { type: String, required: true, unique: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true },
    operation: {
      type: String,
      enum: ['CREATE', 'UPDATE', 'ADD_UNITS', 'ARCHIVE'],
      required: true,
    },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'SYNCED', 'FAILED', 'CONFLICT'],
      default: 'PENDING',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    nextRetryAt: { type: Date, index: true },
    lastAttemptAt: Date,
    lastError: String,
    processedAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

schema.index({ status: 1, nextRetryAt: 1 });
schema.index({ entityType: 1, entityId: 1 });

export const SyncQueueModel = model<SyncQueueDoc>('SyncQueue', schema);
