import { Schema, model, Document } from 'mongoose';
import { Role } from '../types/domain';

export interface UserDoc extends Document {
  publicId: string; // UUID exposed to API (never leak ObjectId semantics)
  fullName: string;
  idNumber: string; // institutional ID, unique, uppercase — the login identity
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
    // Institutional ID (e.g. EMP-00123). Uppercased on write so "emp-00123" and
    // "EMP-00123" are one identity; use normalizeIdNumber() for lookups.
    idNumber: { type: String, required: true, unique: true, uppercase: true, trim: true },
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

/** Canonical form for lookups: the schema uppercases on write, so queries must match. */
export const normalizeIdNumber = (idNumber: string) => idNumber.trim().toUpperCase();

// unique:true on idNumber above already creates the unique index — do not add another.
export const UserModel = model<UserDoc>('User', userSchema);
