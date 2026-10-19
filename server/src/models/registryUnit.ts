import { Schema } from 'mongoose';
import { Condition, UnitStatus } from '../types/domain';

// A catalog record (Equipment / Apparatus) holds the NAME of a thing. A unit is
// one physical instance of it — the thing a student actually picks up, sticks a
// barcode sticker on, borrows and returns. Units are embedded in the catalog record so
// registering "Micropipette 100-1000uL x20" is one atomic write, and so claiming
// one unit is a single-document findOneAndUpdate (no join, no cross-collection
// transaction on the hot borrowing path).
export interface RegistryUnit {
  unitId: string; // UUID; the borrow/return/movement records point at this
  code: string; // EQ-0001 — the unit's own code, and what its barcode encodes
  serialNumber?: string; // required on equipment units; apparatus never sets one
  status: UnitStatus;
  condition: Condition;
  notes?: string;
  createdAt: Date;
}

export const UNIT_STATUS_VALUES: UnitStatus[] = [
  'AVAILABLE',
  'BORROWED',
  'MAINTENANCE',
  'DAMAGED',
  'LOST',
  'RETIRED',
];

export const registryUnitSchema = new Schema<RegistryUnit>(
  {
    unitId: { type: String, required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    serialNumber: { type: String, trim: true },
    status: { type: String, enum: UNIT_STATUS_VALUES, default: 'AVAILABLE' },
    condition: {
      type: String,
      enum: ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'],
      default: 'GOOD',
    },
    notes: String,
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

// A catalog row has no status of its own — it reports the rollup across its
// units, so a staff member scanning the list sees "9 of 12 available" without
// having to open the record.
export interface UnitTally {
  total: number;
  available: number;
  borrowed: number;
  maintenance: number;
  damaged: number;
  lost: number;
  retired: number;
}

export function tallyUnits(units: { status: UnitStatus }[] | undefined): UnitTally {
  const tally: UnitTally = {
    total: 0, available: 0, borrowed: 0,
    maintenance: 0, damaged: 0, lost: 0, retired: 0,
  };
  for (const u of units ?? []) {
    tally.total += 1;
    tally[u.status.toLowerCase() as keyof UnitTally] += 1;
  }
  return tally;
}

/** Worst-first, so a catalog with one damaged unit never reads as healthy. */
const SEVERITY: Record<UnitStatus, number> = {
  AVAILABLE: 1,
  MAINTENANCE: 2,
  BORROWED: 3,
  RETIRED: 4,
  DAMAGED: 5,
  LOST: 6,
};

export function rollupStatus(units: { status: UnitStatus }[] | undefined): UnitStatus | 'EMPTY' {
  const list = units ?? [];
  if (list.length === 0) return 'EMPTY';
  let worst = list[0].status;
  for (const u of list) {
    if (SEVERITY[u.status] > SEVERITY[worst]) worst = u.status;
  }
  return worst;
}


