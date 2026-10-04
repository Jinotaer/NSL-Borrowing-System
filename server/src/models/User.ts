import { Schema, model, Document } from 'mongoose';
import { Role } from '../types/domain';

export interface UserDoc extends Document {
  publicId: string; // UUID exposed to API (never leak ObjectId semantics)
  fullName: string;
  username: string; // unique, lowercase
  email?: string;
  passwordHash: string;
  role: Role;
  active: boolean;
  passwordResetCodeHash?: string;
  passwordResetExpires?: Date;
  passwordResetAttempts: number;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    publicId: { type: String, required: true, unique: true },
    fullName: { type: String, required: true, trim: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    email: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['ADMIN', 'STAFF'], required: true },
    active: { type: Boolean, default: true, index: true },
    passwordResetCodeHash: { type: String, select: false },
    passwordResetExpires: Date,
    passwordResetAttempts: { type: Number, default: 0 },
    lastLoginAt: Date,
  },
  { timestamps: true },
);

// unique:true on username above already creates the unique index — do not add another.
export const UserModel = model<UserDoc>('User', userSchema);
