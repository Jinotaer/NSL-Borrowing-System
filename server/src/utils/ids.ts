import { v4 as uuidv4 } from 'uuid';
import mongoose from 'mongoose';

// UUID v4 for all public identifiers (transactionId, equipmentId, apparatusId,
// unitId, ...). Mongo _id stays ObjectId internally; public id fields use UUIDs.
export const newId = () => uuidv4();

// FOUR code series, two registries, two roles:
//
//   EQ-0001 …    equipment UNIT       one physical instrument/machine
//   APP-0001 …   apparatus UNIT       one physical container/tool
//   EQG-0001 …   equipment CATALOG    a named batch of identical units
//   APPG-0001 …  apparatus CATALOG    a named batch of identical units
//
// Catalog codes are a separate series on purpose. A barcode is only ever
// printed for a unit, so `EQ-####` keeps the invariant "any scannable code is
// exactly one borrowable object" — a catalog is not borrowable, and giving it a
// code in the same series would let a catalog code resolve to a random unit.
// The G also reads as "group" when staff see EQG-0001 in the inventory list.
export const CODE_PAD = 4;
export const CODE_MAX_SEQ = 10 ** CODE_PAD - 1; // 9999 -> padStart would truncate

export type CodePrefix = 'EQ' | 'APP' | 'EQG' | 'APPG';
export type UnitCodePrefix = 'EQ' | 'APP';
export type CatalogCodePrefix = 'EQG' | 'APPG';

/** Which registry a lendable item belongs to. Borrow lines are tagged with this. */
export type ItemKind = 'EQUIPMENT' | 'APPARATUS';

const CODE_RE: Record<CodePrefix, RegExp> = {
  EQ: /^EQ-\d{4}$/,
  APP: /^APP-\d{4}$/,
  EQG: /^EQG-\d{4}$/,
  APPG: /^APPG-\d{4}$/,
};

/** Scannable codes only: unit series, never catalog series. */
export function isValidCode(code: string): boolean {
  const n = code.trim().toUpperCase();
  return CODE_RE.EQ.test(n) || CODE_RE.APP.test(n);
}

export function isValidCatalogCode(code: string): boolean {
  const n = code.trim().toUpperCase();
  return CODE_RE.EQG.test(n) || CODE_RE.APPG.test(n);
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

/** Registry for any code, unit or catalog. Used by reports that see both. */
export function itemKindOf(code: string): ItemKind | null {
  const p = codePrefixOf(code);
  if (!p) return null;
  return p === 'EQ' || p === 'EQG' ? 'EQUIPMENT' : 'APPARATUS';
}

const COUNTER_ID: Record<CodePrefix, string> = {
  EQ: 'equipment_unit',
  APP: 'apparatus_unit',
  EQG: 'equipment_catalog',
  APPG: 'apparatus_catalog',
};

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
  if (typeof seq !== 'number' || seq > CODE_MAX_SEQ) {
    throw new Error(`${prefix} code sequence exhausted (${CODE_MAX_SEQ}).`);
  }
  return `${prefix}-${String(seq).padStart(CODE_PAD, '0')}`;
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
