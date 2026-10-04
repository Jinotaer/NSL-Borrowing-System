import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { Role } from '../types/domain';

export interface TokenPayload {
  userId: string; // User.publicId
  username: string;
  role: Role;
}

export function signToken(payload: TokenPayload): string {
  // @ts-ignore expiresIn typing varies across jsonwebtoken versions
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
}
export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, env.JWT_SECRET) as TokenPayload;
}
