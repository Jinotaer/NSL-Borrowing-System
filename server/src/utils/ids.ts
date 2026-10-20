import { v4 as uuidv4 } from 'uuid';
import mongoose from 'mongoose';

// UUID v4 for internal/public identifiers that staff never read aloud
// (equipmentId, apparatusId, unitId, operationId, ...). Mongo _id stays
// ObjectId internally. Borrowing records use readable codes instead (TXN/BRW).
export const newId = () => uuidv4();

// SIX code series, two registries plus borrowing:
//
//   EQ-0001      equipment UNIT       one physical instrument/machine
//   APP-0001     apparatus UNIT       one physical container/tool
//   EQG-0001     equipment CATALOG    a named batch of identical units
//   APPG-0001    apparatus CATALOG    a named batch of identical units
//   TXN-00001    borrow TRANSACTION   exactly one physical item out on loan
//   BRW-00001    borrow BATCH         one borrow action, grouping TXNs
//
// Catalog codes are a separate series on purpose. A barcode is only ever
// printed for a unit, so `EQ-####` keeps the invariant "any scannable code is
// exactly one borrowable object" -- a catalog is not borrowable, and giving it a
// code in the same series would let a catalog code resolve to a random unit.
// The G also reads as "group" when staff see EQG-0001 in the inventory list.
//
// TXN/BRW use five digits because borrows accumulate much faster than stock:
// a four-digit series would exhaust after 9,999 loans.
export const CODE_PAD = 4;
export const CODE_MAX_SEQ = 10 ** CODE_PAD - 1; // 9999 -> padStart would truncate
export const BORROW_CODE_PAD = 5;
export const BORROW_CODE_MAX_SEQ = 10 ** BORROW_CODE_PAD - 1; // 99999

export type CodePrefix = 'EQ' | 'APP' | 'EQG' | 'APPG' | 'TXN' | 'BRW';
export type UnitCodePrefix = 'EQ' | 'APP';
export type CatalogCodePrefix = 'EQG' | 'APPG';
export type BorrowCodePrefix = 'TXN' | 'BRW';

/** Which registry a lendable item belongs to. Borrow lines are tagged with this. */
export type ItemKind = 'EQUIPMENT' | 'APPARATUS';

const CODE_RE: Record<CodePrefix, RegExp> = {
  EQ: /^EQ-\d{4}$/,
  APP: /^APP-\d{4}$/,
  EQG: /^EQG-\d{4}$/,
  APPG: /^APPG-\d{4}$/,
  TXN: /^TXN-\d{5}$/,
  BRW: /^BRW-\d{5}$/,
};

/** Scannable codes only: unit series, never catalog or borrowing series. */
export function isValidCode(code: string): boolean {
  const n = code.trim().toUpperCase();
  return CODE_RE.EQ.test(n) || CODE_RE.APP.test(n);
}

export function isValidCatalogCode(code: string): boolean {
  const n = code.trim().toUpperCase();
  return CODE_RE.EQG.test(n) || CODE_RE.APPG.test(n);
}

export function isValidTransactionCode(code: string): boolean {
  return CODE_RE.TXN.test(code.trim().toUpperCase());
}

export function isValidBatchCode(code: string): boolean {
  return CODE_RE.BRW.test(code.trim().toUpperCase());
}

export function codePrefixOf(code: string): CodePrefix | null {
  const n = code.trim().toUpperCase();
  for (const p of Object.keys(CODE_RE) as CodePrefix[]) {
    if (CODE_RE[p].test(n)) return p;
  }
  return null;
}

export function unitCodePrefixOf(code: string): UnitCodePrefix | null {
  const n = code.trim().toUpperCase();
  if (CODE_RE.EQ.test(n)) return 'EQ';
  if (CODE_RE.APP.test(n)) return 'APP';
  return null;
}

export function catalogCodePrefixOf(code: string): CatalogCodePrefix | null {
  const n = code.trim().toUpperCase();
  if (CODE_RE.EQG.test(n)) return 'EQG';
  if (CODE_RE.APPG.test(n)) return 'APPG';
  return null;
}

/** Registry for any item code, unit or catalog. Borrowing codes are not items. */
export function itemKindOf(code: string): ItemKind | null {
  const p = codePrefixOf(code);
  if (!p) return null;
  if (p === 'EQ' || p === 'EQG') return 'EQUIPMENT';
  if (p === 'APP' || p === 'APPG') return 'APPARATUS';
  return null;
}

const COUNTER_ID: Record<CodePrefix, string> = {
  EQ: 'equipment_unit',
  APP: 'apparatus_unit',
  EQG: 'equipment_catalog',
  APPG: 'apparatus_catalog',
  TXN: 'borrow_transaction',
  BRW: 'borrow_batch',
};

const isBorrowPrefix = (prefix: CodePrefix): prefix is BorrowCodePrefix =>
  prefix === 'TXN' || prefix === 'BRW';

// Atomic counter: findOneAndUpdate with upsert + $inc is a single atomic document
// update, so concurrent creates can never mint the same sequence number. Must be
// called inside the create transaction so a rollback also rolls back the counter.
export async function nextCode(prefix: CodePrefix, session?: mongoose.ClientSession): Promise<string> {
  // Driver returns the document directly (v6+); older typings expose it under
  // `value`. Accept either so this keeps working across driver bumps.
  const result = (await mongoose.connection
    .collection('counters')
    .findOneAndUpdate(
      { _id: COUNTER_ID[prefix] } as never,
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after', session } as never,
    )) as unknown as { seq?: number; value?: { seq?: number } } | null;

  const seq = result?.seq ?? result?.value?.seq;
  const pad = isBorrowPrefix(prefix) ? BORROW_CODE_PAD : CODE_PAD;
  const max = isBorrowPrefix(prefix) ? BORROW_CODE_MAX_SEQ : CODE_MAX_SEQ;
  if (typeof seq !== 'number' || seq > max) {
    throw new Error(`${prefix} code sequence exhausted (${max}).`);
  }
  return `${prefix}-${String(seq).padStart(pad, '0')}`;
}

/**
 * Mint `count` consecutive codes. Used when staff register "add 20 units" to an
 * existing catalog. Each call is still one atomic $inc inside the caller's
 * transaction, so a rollback unwinds the whole batch.
 */
export async function nextCodes(
  prefix: CodePrefix,
  count: number,
  session?: mongoose.ClientSession,
): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) out.push(await nextCode(prefix, session));
  return out;
}
