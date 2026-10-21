import { Schema, model, Document } from 'mongoose';
import { Condition } from '../types/domain';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

export interface ConditionLogDoc extends Document, SyncMetaFields {
  logId: string;
  itemKind: 'EQUIPMENT' | 'APPARATUS';
  itemId: string;
  unitId: string;
  previousCondition?: Condition;
  newCondition: Condition;
  notes?: string;
  recordedBy: string;
  timestamp: Date;
}

const schema = new Schema<ConditionLogDoc>(
  {
    logId: { type: String, required: true, unique: true },
    itemKind: { type: String, enum: ['EQUIPMENT', 'APPARATUS'], required: true },
    itemId: { type: String, required: true, index: true },
    unitId: { type: String, required: true, index: true },
    previousCondition: String,
    newCondition: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'], required: true },
    notes: String,
    recordedBy: { type: String, required: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

schema.plugin(syncMetadataPlugin);

export const ConditionLogModel = model<ConditionLogDoc>('ConditionLog', schema);