import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { Role } from '../types/domain';

export interface TokenPayload {
  userId: string; // User.publicId
  idNumber: string;
  role: Role;
  /** User.tokenVersion at issue time; a mismatch means the password changed. */
  ver?: number;
}

export const tokenVersionOf = (user: { tokenVersion?: number }): number => user.tokenVersion ?? 0;

export function signToken(payload: TokenPayload): string {
  // @ts-ignore expiresIn typing varies across jsonwebtoken versions
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
}
export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, env.JWT_SECRET) as TokenPayload;
}
