import { Schema, model, Document } from 'mongoose';
import { Role, USER_POSITIONS, UserPosition } from '../types/domain';
import { syncMetadataPlugin } from '../sync/metadata';

export interface UserDoc extends Document {
  publicId: string; // UUID exposed to API (never leak ObjectId semantics)
  fullName: string;
  idNumber: string; // institutional ID, unique, uppercase — the login identity
  email?: string;
  passwordHash: string;
  role: Role;
  /** Plantilla position; optional so accounts created before this field stay valid. */
  position?: UserPosition;
  active: boolean;
  approvalPending: boolean;
  /** Bumped on password change/reset; tokens with an older version are refused. */
  tokenVersion: number;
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
    position: { type: String, enum: [...USER_POSITIONS] },
    active: { type: Boolean, default: true, index: true },
    approvalPending: { type: Boolean, default: false, index: true },
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: Date,
  },
  { timestamps: true },
);

/** Canonical form for lookups: the schema uppercases on write, so queries must match. */
export const normalizeIdNumber = (idNumber: string) => idNumber.trim().toUpperCase();

userSchema.plugin(syncMetadataPlugin);

// unique:true on idNumber above already creates the unique index — do not add another.
export const UserModel = model<UserDoc>('User', userSchema);
