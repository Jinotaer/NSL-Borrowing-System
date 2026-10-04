import { Schema, model, Document } from 'mongoose';

// ID custody: boolean flags + timestamps only. NEVER store ID images.
export interface IdCustodyDoc extends Document {
  transactionId: string;
  surrendered: boolean;
  surrenderedAt?: Date;
  returned: boolean;
  returnedAt?: Date;
  recordedBy: string;
}

const schema = new Schema<IdCustodyDoc>(
  {
    transactionId: { type: String, required: true, unique: true },
    surrendered: { type: Boolean, default: false },
    surrenderedAt: Date,
    returned: { type: Boolean, default: false },
    returnedAt: Date,
    recordedBy: { type: String, required: true },
  },
  { timestamps: true },
);

export const IdCustodyModel = model<IdCustodyDoc>('IdCustody', schema);
