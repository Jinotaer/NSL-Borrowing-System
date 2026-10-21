import { Schema, model, Document } from 'mongoose';
import { Condition } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

export interface ReturnedItem {
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string;
  unitId: string;
  code: string;
  quantity: number;
  conditionAfter: Condition;
  note?: string;
}

export interface ReturnRecordDoc extends Document, SyncMetaFields {
  returnId: string; // UUID
  transactionId: string;
  returnedItems: ReturnedItem[];
  returnedAt: Date;
  processedBy: string;
  notes?: string;
  createdAt: Date;
}

const returnedItemSchema = new Schema<ReturnedItem>(
  {
    itemKind: { type: String, enum: ['EQUIPMENT', 'APPARATUS'], required: true },
    itemId: { type: String, required: true },
    unitId: { type: String, required: true },
    code: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    conditionAfter: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'], default: 'GOOD' },
    note: String,
  },
  { _id: false },
);

const returnSchema = new Schema<ReturnRecordDoc>(
  {
    returnId: { type: String, required: true, unique: true },
    transactionId: { type: String, required: true, index: true },
    returnedItems: { type: [returnedItemSchema], required: true },
    returnedAt: { type: Date, default: Date.now },
    processedBy: { type: String, required: true },
    notes: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

returnSchema.index({ transactionId: 1, returnedAt: -1 });
returnSchema.plugin(syncMetadataPlugin);

export const ReturnRecordModel = model<ReturnRecordDoc>('ReturnRecord', returnSchema);