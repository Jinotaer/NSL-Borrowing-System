import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { CounterModel } from '../models/Counter';

// UUID v4 for internal/public identifiers that staff never read aloud
// (equipmentId, apparatusId, unitId, operationId, ...). Mongo _id stays
// ObjectId internally. Borrowing records use readable codes instead (TXN/BRW).
export const newId = () => randomUUID();

// Code series, two registries plus borrowing:
//
//   EQ-0001      equipment UNIT       one physical instrument/machine
//   BA-0001      apparatus GROUP      category prefix + quantity balance
//   APP-0001     apparatus GROUP      legacy pre-category code
//   EQG-0001     equipment CATALOG    a named batch of identical units
//   APPG-0001    apparatus CATALOG    one catalog owning one apparatus group
//   TXN-00001    borrow TRANSACTION   one equipment unit or apparatus quantity
//   BRW-00001    borrow BATCH         one borrow action, grouping TXNs
//   CHM-0001     chemical             one consumable product, one barcode
//   CHT-00001    chemical TRANSACTION one use/receive/adjust receipt
//
// Apparatus units use the category's two-letter prefix (BA, CA, PA, GL) and a
// per-prefix counter, so Biology and Chemistry each start at 0001. The legacy
// APP-#### series is still recognised for databases created before category
// prefixes; new apparatus never mints it.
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

export type CodePrefix = 'EQ' | 'APP' | 'EQG' | 'APPG' | 'TXN' | 'BRW' | 'CHM' | 'CHT';
export type UnitCodePrefix = 'EQ' | 'APP' | 'CATEGORY';
export type CatalogCodePrefix = 'EQG' | 'APPG';
export type BorrowCodePrefix = 'TXN' | 'BRW';
export type ChemicalCodePrefix = 'CHM' | 'CHT';

/** Apparatus category prefixes are exactly two uppercase letters. */
export const CATEGORY_PREFIX_RE = /^[A-Z]{2}$/;
/** EQ is reserved for equipment units, so a category can never shadow it. */
export const RESERVED_CATEGORY_PREFIXES = new Set(['EQ']);

export function normalizeCategoryPrefix(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidCategoryPrefix(value: string): boolean {
  const prefix = normalizeCategoryPrefix(value);
  return CATEGORY_PREFIX_RE.test(prefix) && !RESERVED_CATEGORY_PREFIXES.has(prefix);
}

/** Which registry a lendable item belongs to. Borrow lines are tagged with this. */
export type ItemKind = 'EQUIPMENT' | 'APPARATUS';

const CODE_RE: Record<CodePrefix, RegExp> = {
  EQ: /^EQ-\d{4}$/,
  APP: /^APP-\d{4}$/,
  EQG: /^EQG-\d{4}$/,
  APPG: /^APPG-\d{4}$/,
  TXN: /^TXN-\d{5}$/,
  BRW: /^BRW-\d{5}$/,
  CHM: /^CHM-\d{4}$/,
  CHT: /^CHT-\d{5}$/,
};

// Scannable codes: the legacy APP-#### series, a two-letter apparatus category
// prefix, or a three-letter CHM chemical code. Catalog codes still never match.
const UNIT_CODE_RE = /^(APP|[A-Z]{2}|CHM)-\d{4}$/;

/** Scannable codes only: unit series, never catalog or borrowing series. */
export function isValidCode(code: string): boolean {
  return UNIT_CODE_RE.test(code.trim().toUpperCase());
}

export function isEquipmentUnitCode(code: string): boolean {
  return CODE_RE.EQ.test(code.trim().toUpperCase());
}

/** True for category-prefixed apparatus units and the legacy APP-#### series. */
export function isApparatusUnitCode(code: string): boolean {
  const n = code.trim().toUpperCase();
  if (CODE_RE.EQ.test(n) || CODE_RE.CHM.test(n)) return false;
  return CODE_RE.APP.test(n) || UNIT_CODE_RE.test(n);
}

/** Chemical product codes are scannable but are not lendable registry items. */
export function isChemicalCode(code: string): boolean {
  return CODE_RE.CHM.test(code.trim().toUpperCase());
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
  if (UNIT_CODE_RE.test(n)) return 'CATEGORY';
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
  if (p === 'EQ' || p === 'EQG') return 'EQUIPMENT';
  if (p === 'APP' || p === 'APPG') return 'APPARATUS';
  if (isApparatusUnitCode(code)) return 'APPARATUS';
  return null;
}

const COUNTER_ID: Record<CodePrefix, string> = {
  EQ: 'equipment_unit',
  APP: 'apparatus_unit',
  EQG: 'equipment_catalog',
  APPG: 'apparatus_catalog',
  TXN: 'borrow_transaction',
  BRW: 'borrow_batch',
  CHM: 'chemical',
  CHT: 'chemical_transaction',
};

const usesLongPad = (prefix: CodePrefix): prefix is BorrowCodePrefix | 'CHT' =>
  prefix === 'TXN' || prefix === 'BRW' || prefix === 'CHT';

// Atomic counter: findOneAndUpdate with upsert + $inc is a single atomic document
// update, so concurrent creates can never mint the same sequence number. Must be
// called inside the create transaction so a rollback also rolls back the counter.
async function nextSequence(
  counterId: string,
  prefix: string,
  pad: number,
  max: number,
  session?: mongoose.ClientSession,
): Promise<string> {
  // Driver returns the document directly (v6+); older typings expose it under
  // `value`. Accept either so this keeps working across driver bumps.
  // The Counter model (not the raw collection) stamps sync metadata so the
  // sequence is included in the one-way cloud backup.
  const result = (await CounterModel.findOneAndUpdate(
    { _id: counterId },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  )) as unknown as { seq?: number; value?: { seq?: number } } | null;

  const seq = result?.seq ?? result?.value?.seq;
  if (typeof seq !== 'number' || seq > max) {
    throw new Error(`${prefix} code sequence exhausted (${max}).`);
  }
  return `${prefix}-${String(seq).padStart(pad, '0')}`;
}

export async function nextCode(prefix: CodePrefix, session?: mongoose.ClientSession): Promise<string> {
  const long = usesLongPad(prefix);
  return nextSequence(
    COUNTER_ID[prefix],
    prefix,
    long ? BORROW_CODE_PAD : CODE_PAD,
    long ? BORROW_CODE_MAX_SEQ : CODE_MAX_SEQ,
    session,
  );
}

/**
 * Mint one apparatus code from the category's own counter. Each prefix (BA, CA,
 * PA, GL) starts at 0001 and advances independently. Callers must validate the
 * prefix through `isValidCategoryPrefix` before reaching here.
 */
export async function nextCategoryCode(
  categoryPrefix: string,
  session?: mongoose.ClientSession,
): Promise<string> {
  const prefix = normalizeCategoryPrefix(categoryPrefix);
  if (!isValidCategoryPrefix(prefix)) {
    throw new Error(`Invalid apparatus category prefix "${categoryPrefix}".`);
  }
  return nextSequence(`apparatus_unit:${prefix}`, prefix, CODE_PAD, CODE_MAX_SEQ, session);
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

export async function nextCategoryCodes(
  categoryPrefix: string,
  count: number,
  session?: mongoose.ClientSession,
): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(await nextCategoryCode(categoryPrefix, session));
  }
  return out;
}
