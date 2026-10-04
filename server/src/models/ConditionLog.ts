import { Schema, model, Document } from 'mongoose';
import { Condition } from '../types/domain';

export interface ConditionLogDoc extends Document {
  logId: string;
  equipmentId: string;
  unitId?: string;
  previousCondition?: Condition;
  newCondition: Condition;
  notes?: string;
  recordedBy: string;
  timestamp: Date;
}

const schema = new Schema<ConditionLogDoc>(
  {
    logId: { type: String, required: true, unique: true },
    equipmentId: { type: String, required: true, index: true },
    unitId: { type: String, index: true },
    previousCondition: String,
    newCondition: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'], required: true },
    notes: String,
    recordedBy: { type: String, required: true },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

export const ConditionLogModel = model<ConditionLogDoc>('ConditionLog', schema);
