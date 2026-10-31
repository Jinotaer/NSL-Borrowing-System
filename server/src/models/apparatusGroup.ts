import { Schema } from 'mongoose';
import { UnitStatus } from '../types/domain';

/**
 * Apparatus is tracked as one physical group/container, not as one record per
 * washable piece. A beaker catalog with 30 beakers has ONE barcode (CA-0001) and
 * a quantity balance. The buckets below are the live stock balance; every
 * transition is also written to InventoryMovement so history can be replayed.
 */
export type QuantityBucket =
  | 'pending'
  | 'available'
  | 'borrowed'
  | 'damaged'
  | 'maintenance'
  | 'missing'
  | 'retired';

export const QUANTITY_BUCKETS: QuantityBucket[] = [
  'pending',
  'available',
  'borrowed',
  'damaged',
  'maintenance',
  'missing',
  'retired',
];

export type QuantityBuckets = Record<QuantityBucket, number>;

export interface SemesterSnapshot {
  label: string;
  startAt: Date;
  endAt: Date;
  startQuantity: number;
  endQuantity: number;
  capturedAt: Date;
}

export interface ApparatusGroup {
  groupId: string;
  /** The group barcode, e.g. CA-0001. One per catalog. */
  code: string;
  quantities: QuantityBuckets;
  /** Set once staff confirm the opening physical count. */
  openingVerifiedAt?: Date;
  openingVerifiedBy?: string;
  semesterSnapshots: SemesterSnapshot[];
  createdAt: Date;
  updatedAt: Date;
}

export const emptyQuantities = (): QuantityBuckets => ({
  pending: 0,
  available: 0,
  borrowed: 0,
  damaged: 0,
  maintenance: 0,
  missing: 0,
  retired: 0,
});

/**
 * Pieces physically on hand. Missing stock is tracked for reporting but is no
 * longer part of the group, so it is deliberately excluded here. Damaged,
 * borrowed, pending and retired pieces still exist and remain in the total.
 */
export const totalQuantity = (q: Partial<QuantityBuckets> | undefined): number =>
  QUANTITY_BUCKETS.reduce(
    (sum, bucket) => sum + (bucket === 'missing' ? 0 : (q?.[bucket] ?? 0)),
    0,
  );

/**
 * Full book count at an instant, including pieces already missing. This is the
 * opening stock in a semester report: a piece that was lost before the semester
 * began is still part of the number the lab started with.
 */
export const bookQuantity = (q: Partial<QuantityBuckets> | undefined): number =>
  QUANTITY_BUCKETS.reduce((sum, bucket) => sum + (q?.[bucket] ?? 0), 0);

export type GroupStatus = UnitStatus | 'EMPTY' | 'PENDING_VERIFICATION' | 'DISPOSABLE';

/**
 * Worst-first summary for the inventory row. A group with one damaged beaker
 * must not read as purely available; pending-only stock must not read as
 * borrowable. Missing is checked before EMPTY because a group whose whole count
 * was lost has no on-hand total but must still read as LOST, not blank.
 */
export function groupStatus(q: Partial<QuantityBuckets> | undefined, disposable = false): GroupStatus {
  // Single-use apparatus is consumed, never lent, so its catalog-level flag
  // outranks the stock rollup.
  if (disposable) return 'DISPOSABLE';
  // Read bucket-by-bucket instead of spreading `q`. Callers pass
  // `doc.group.quantities`, which is a Mongoose subdocument: spreading it copies
  // internals ($__, _doc, ...) rather than the bucket paths, so every count read
  // as zero and every populated group fell through to EMPTY ("No items yet").
  const count = (bucket: QuantityBucket) => Number(q?.[bucket] ?? 0);
  if (count('missing') > 0) return 'LOST';
  if (QUANTITY_BUCKETS.every((bucket) => bucket === 'missing' || count(bucket) === 0)) {
    return 'EMPTY';
  }
  if (count('damaged') > 0) return 'DAMAGED';
  if (count('borrowed') > 0) return 'BORROWED';
  if (count('maintenance') > 0) return 'MAINTENANCE';
  if (count('retired') > 0) return 'RETIRED';
  if (count('pending') > 0) return 'PENDING_VERIFICATION';
  return 'AVAILABLE';
}

/** A group is lendable when its opening count is verified and stock is free. */
export function isGroupBorrowable(group: Partial<ApparatusGroup> | undefined, quantity = 1): boolean {
  return Boolean(
    group?.openingVerifiedAt &&
      (group.quantities?.available ?? 0) >= quantity,
  );
}

const quantitiesSchema = new Schema<QuantityBuckets>(
  {
    pending: { type: Number, default: 0, min: 0 },
    available: { type: Number, default: 0, min: 0 },
    borrowed: { type: Number, default: 0, min: 0 },
    damaged: { type: Number, default: 0, min: 0 },
    maintenance: { type: Number, default: 0, min: 0 },
    missing: { type: Number, default: 0, min: 0 },
    retired: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const semesterSnapshotSchema = new Schema<SemesterSnapshot>(
  {
    label: { type: String, required: true, trim: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    startQuantity: { type: Number, required: true, min: 0 },
    endQuantity: { type: Number, required: true, min: 0 },
    capturedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

export const apparatusGroupSchema = new Schema<ApparatusGroup>(
  {
    groupId: { type: String, required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    quantities: { type: quantitiesSchema, default: emptyQuantities },
    openingVerifiedAt: Date,
    openingVerifiedBy: String,
    semesterSnapshots: { type: [semesterSnapshotSchema], default: [] },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);
