import { Schema, model, Document } from 'mongoose';
import { syncMetadataPlugin } from '../sync/metadata';

export interface SystemSettingDoc extends Document {
  key: string;
  value: unknown;
  updatedBy?: string;
  updatedAt: Date;
}

const schema = new Schema<SystemSettingDoc>(
  {
    key: { type: String, required: true, unique: true },
    value: Schema.Types.Mixed,
    updatedBy: String,
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);

schema.plugin(syncMetadataPlugin);

export const SystemSettingModel = model<SystemSettingDoc>('SystemSetting', schema);
