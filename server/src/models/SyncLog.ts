import { Schema, model, Document } from 'mongoose';

export interface SyncLogDoc extends Document {
  syncId: string;
  operationId: string;
  direction: 'PUSH';
  result: 'SUCCESS' | 'FAILED' | 'CONFLICT' | 'SKIPPED';
  detail?: string;
  timestamp: Date;
}

const schema = new Schema<SyncLogDoc>(
  {
    syncId: { type: String, required: true, unique: true },
    operationId: { type: String, required: true, index: true },
    direction: { type: String, default: 'PUSH' },
    result: { type: String, enum: ['SUCCESS', 'FAILED', 'CONFLICT', 'SKIPPED'], required: true },
    detail: String,
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

export const SyncLogModel = model<SyncLogDoc>('SyncLog', schema);
