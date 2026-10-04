import bcrypt from 'bcryptjs';
import argon2 from 'argon2';
import { env } from '../config/env';

// Prefer Argon2id when available; fall back to bcryptjs (pure-JS, no native build).
// Stored format is self-describing ($argon2id$... or $2b$...), verify() auto-detects.
export async function hashPassword(plain: string): Promise<string> {
  try {
    return await argon2.hash(plain, { type: argon2.argon2id });
  } catch {
    return bcrypt.hash(plain, env.BCRYPT_ROUNDS);
  }
}
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    if (hash.startsWith('$argon2')) return await argon2.verify(hash, plain);
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}
