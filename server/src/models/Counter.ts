import { Schema, model } from 'mongoose';
import { syncMetadataPlugin } from '../sync/metadata';

// Human-readable code sequences (EQ-0001, TXN-000001, ...). Backed up so a
// rebuilt install resumes numbering instead of minting codes that already
// exist in the recovered inventory.
export interface CounterDoc {
  _id: string;
  seq: number;
}

const schema = new Schema<CounterDoc>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true },
  },
  { versionKey: false },
);

schema.plugin(syncMetadataPlugin);

export const CounterModel = model<CounterDoc>('Counter', schema);
