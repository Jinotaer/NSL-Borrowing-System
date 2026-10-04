import { v4 as uuidv4 } from 'uuid';

// UUID v4 for all public identifiers (transactionId, unitId, operationId, ...).
// Mongo _id stays ObjectId internally; public id fields use UUID strings.
export const newId = () => uuidv4();

// QR format: LT-UNIT-XXXXXX (6 uppercase alphanumerics, no ambiguous 0/O 1/I)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateUnitQr(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return `LT-UNIT-${suffix}`;
}
export function isValidUnitQr(qr: string): boolean {
  return /^LT-UNIT-[A-HJ-NP-Z2-9]{6}$/.test(qr);
}
