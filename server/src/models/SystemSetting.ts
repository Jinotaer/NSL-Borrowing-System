import { Schema, model, Document } from 'mongoose';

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

export const SystemSettingModel = model<SystemSettingDoc>('SystemSetting', schema);
