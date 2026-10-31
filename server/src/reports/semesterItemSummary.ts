import { ApparatusModel } from '../models/Apparatus';
import { InventoryMovementModel } from '../models/InventoryMovement';
import {
  bookQuantity,
  emptyQuantities,
  groupStatus,
  QuantityBuckets,
  totalQuantity,
} from '../models/apparatusGroup';
import { ConflictError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { SemesterService } from '../services/SemesterService';
import { parseSemesterDate } from '../utils/semester';

/**
 * Semester quantities for apparatus groups. Start and end balances are
 * replayed from the movement ledger so a past range shows the real opening
 * and closing stock. Groups created before the movement ledger existed have
 * no history to replay, so their live balance is used instead of reporting 0.
 */
export async function semesterItemSummary(params: {
  /** Saved semester. Takes precedence over start/end. */
  semesterId?: string;
  /** Legacy/custom range fallback for direct API callers. */
  start?: string;
  end?: string;
  search?: string;
}) {
  const now = new Date();
  const semester = params.semesterId ? await SemesterService.getById(params.semesterId) : null;

  let start: Date;
  let end: Date;
  let asOf: Date | undefined;
  if (semester) {
    if (semester.status === 'UPCOMING') {
      throw new ConflictError(ErrorCodes.SEMESTER_NOT_STARTED, 'This semester has not started yet.');
    }
    start = semester.startDate;
    // A closed semester is frozen at its end date. An active one reports the
    // end balance as of today, which is what staff can actually verify.
    end = semester.status === 'ACTIVE'
      ? new Date(Math.min(now.getTime(), semester.endDate.getTime()))
      : semester.endDate;
    asOf = semester.status === 'ACTIVE' ? end : undefined;
  } else {
    start = params.start
      ? parseSemesterDate(params.start, 'start')
      : new Date(now.getFullYear(), 0, 1);
    end = params.end ? parseSemesterDate(params.end, 'end') : now;
  }

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ValidationError('Semester start and end must be valid dates');
  }
  if (end < start) throw new ValidationError('Semester end must be after the start');

  const search = params.search?.trim().toLowerCase();
  const catalogs = await ApparatusModel.find({})
    .select('apparatusId code name category group')
    .lean();

  const ids = (catalogs as any[]).map((c) => c.apparatusId);
  // Keep movements after a closed semester's end in the ledger read: the
  // fallback rewinds today's live balance, so it must undo those changes too.
  const movements = await InventoryMovementModel.find({
    itemKind: 'APPARATUS',
    itemId: { $in: ids },
    timestamp: { $lte: now },
  })
    .select('itemId unitId type quantity quantityDelta fromBucket toBucket timestamp')
    .sort({ timestamp: 1 })
    .lean();

  const byItem = new Map<string, any[]>();
  for (const movement of movements as any[]) {
    const list = byItem.get(movement.itemId) ?? [];
    list.push(movement);
    byItem.set(movement.itemId, list);
  }

  const applyMovement = (buckets: QuantityBuckets, movement: any) => {
    const quantity = movement.quantity ?? 1;
    if (movement.fromBucket) {
      buckets[movement.fromBucket as keyof QuantityBuckets] = Math.max(
        0,
        buckets[movement.fromBucket as keyof QuantityBuckets] - quantity,
      );
    }
    if (movement.toBucket) {
      buckets[movement.toBucket as keyof QuantityBuckets] += quantity;
    }
    if (!movement.fromBucket && !movement.toBucket) {
      // Legacy movements stored only the delta.
      if (movement.type === 'BORROW') {
        buckets.available = Math.max(0, buckets.available - quantity);
        buckets.borrowed += quantity;
      } else if (movement.type === 'RETURN') {
        buckets.borrowed = Math.max(0, buckets.borrowed - quantity);
        buckets.available += quantity;
      } else if (movement.type === 'DAMAGED') {
        buckets.borrowed = Math.max(0, buckets.borrowed - quantity);
        buckets.damaged += quantity;
      } else if (movement.type === 'LOST') {
        buckets.borrowed = Math.max(0, buckets.borrowed - quantity);
        buckets.missing += quantity;
      } else if ((movement.quantityDelta ?? 0) > 0) {
        buckets.available += movement.quantityDelta;
      }
    }
  };

  const bucketsAt = (list: any[], cutoff: Date, inclusive: boolean): QuantityBuckets => {
    const buckets = emptyQuantities();
    for (const movement of list) {
      const at = new Date(movement.timestamp);
      if (at > cutoff || (!inclusive && at.getTime() === cutoff.getTime())) break;
      applyMovement(buckets, movement);
    }
    return buckets;
  };

  /** Replay every movement before `endIndex`; used for an item's first use. */
  const bucketsThrough = (list: any[], endIndex: number): QuantityBuckets => {
    const buckets = emptyQuantities();
    for (let i = 0; i < endIndex; i += 1) applyMovement(buckets, list[i]);
    return buckets;
  };

  /**
   * Rewind the live balance to a cutoff by undoing movements after it. This
   * is the fallback for legacy groups whose movement history starts after
   * their stock did: a forward replay from zero would report an opening count
   * of 0 even though the group already held stock.
   */
  const bucketsBefore = (
    list: any[],
    cutoff: Date,
    inclusive: boolean,
    current: QuantityBuckets,
  ): QuantityBuckets => {
    const buckets: QuantityBuckets = { ...current };
    const add = (bucket: keyof QuantityBuckets, quantity: number) => {
      buckets[bucket] += quantity;
    };
    const subtract = (bucket: keyof QuantityBuckets, quantity: number) => {
      buckets[bucket] = Math.max(0, buckets[bucket] - quantity);
    };

    for (let i = list.length - 1; i >= 0; i -= 1) {
      const movement = list[i];
      const at = new Date(movement.timestamp);
      if (at < cutoff) break;
      if (at.getTime() === cutoff.getTime() && inclusive) continue;
      const quantity = movement.quantity ?? 1;
      if (movement.fromBucket) add(movement.fromBucket as keyof QuantityBuckets, quantity);
      if (movement.toBucket) subtract(movement.toBucket as keyof QuantityBuckets, quantity);
      if (!movement.fromBucket && !movement.toBucket) {
        // Legacy movements stored only the delta.
        if (movement.type === 'BORROW') {
          subtract('borrowed', quantity);
          add('available', quantity);
        } else if (movement.type === 'RETURN') {
          subtract('available', quantity);
          add('borrowed', quantity);
        } else if (movement.type === 'DAMAGED') {
          subtract('damaged', quantity);
          add('borrowed', quantity);
        } else if (movement.type === 'LOST') {
          subtract('missing', quantity);
          add('borrowed', quantity);
        } else if ((movement.quantityDelta ?? 0) !== 0) {
          subtract('available', movement.quantityDelta);
        }
      }
    }
    return buckets;
  };

  const periodLabels = ['Weeks 1-7', 'Weeks 8-14', 'Weeks 15-21', 'Weeks 22-28', 'Weeks 29-end'];
  const rows = (catalogs as any[])
    .map((catalog) => {
      const list = byItem.get(catalog.apparatusId) ?? [];
      const current: QuantityBuckets = {
        ...emptyQuantities(),
        ...(catalog.group?.quantities ?? {}),
      };
      const forwardStart = bucketsAt(list, start, false);
      const forwardEnd = bucketsAt(list, end, true);
      // Legacy groups can hold stock without an INITIAL_STOCK movement. If
      // the ledger's closing balance does not match the live group, rewind
      // from the live balance so Start/End do not silently read zero.
      const ledgerMatchesCurrent =
        bookQuantity(forwardEnd) === bookQuantity(current);

      const firstMovementAt = list.length ? new Date(list[0].timestamp) : null;
      // A group registered after the semester opened still has an opening
      // count: the stock it was created with. Use the state just before the
      // first real use, not zero, so an item that is in inventory is never
      // shown with no start-of-semester quantity. A group whose first
      // movement lands after the semester ended did not exist in the period
      // and must keep reporting zero.
      const firstUseIndex = list.findIndex(
        (movement) =>
          movement.type === 'BORROW' ||
          movement.type === 'RETURN' ||
          movement.type === 'DAMAGED' ||
          movement.type === 'LOST' ||
          movement.type === 'RETIRED' ||
          (movement.fromBucket && movement.fromBucket !== 'pending'),
      );
      const openingBuckets =
        firstUseIndex >= 0 ? bucketsThrough(list, firstUseIndex) : current;
      const registeredDuringSemester =
        firstMovementAt !== null &&
        firstMovementAt > start &&
        firstMovementAt <= end;
      const openedAfterStart =
        registeredDuringSemester &&
        bookQuantity(forwardStart) === 0 &&
        bookQuantity(openingBuckets) > 0;

      const startBuckets = openedAfterStart
        ? openingBuckets
        : ledgerMatchesCurrent
          ? forwardStart
          : bucketsBefore(list, start, false, current);
      const endBuckets = ledgerMatchesCurrent
        ? forwardEnd
        : bucketsBefore(list, end, true, current);
      const borrowedPeriods = [0, 0, 0, 0, 0];
      let borrowed = 0;
      let returned = 0;
      let damaged = 0;
      let missing = 0;
      let added = 0;
      for (const movement of list) {
        const at = new Date(movement.timestamp);
        if (at < start || at > end) continue;
        const quantity = movement.quantity ?? 1;
        const dayIndex = Math.min(4, Math.floor((at.getTime() - start.getTime()) / 86_400_000 / 7));
        if (movement.type === 'BORROW') {
          borrowed += quantity;
          borrowedPeriods[Math.max(0, dayIndex)] += quantity;
        } else if (movement.type === 'RETURN') {
          returned += quantity;
        } else if (movement.type === 'DAMAGED') {
          damaged += quantity;
        } else if (movement.type === 'LOST') {
          missing += quantity;
        }

        // Stock added during the period has a destination bucket and no
        // source: initial stock, replenishment, or a cross-registry move.
        if (!movement.fromBucket) {
          if (
            movement.toBucket &&
            (movement.type === 'INITIAL_STOCK' || movement.type === 'ADJUSTMENT')
          ) {
            added += quantity;
          } else if (
            !movement.toBucket &&
            (movement.quantityDelta ?? 0) > 0 &&
            movement.type !== 'BORROW' &&
            movement.type !== 'RETURN'
          ) {
            added += movement.quantityDelta;
          }
        }
      }

      const startBookQuantity = bookQuantity(startBuckets);
      const endDamaged = endBuckets.damaged;
      const endMissing = endBuckets.missing;
      const endRetired = endBuckets.retired;
      const endBorrowed = endBuckets.borrowed;
      // Rebuild from the ending book count so every removal reduces the
      // balance. In the normal flow this equals start + added - deductions;
      // it also catches a unit moved to the other registry, which leaves
      // `available` without being an addition or one of the loss buckets.
      const endOfSem =
        bookQuantity(endBuckets) - endDamaged - endMissing - endRetired - endBorrowed;
      return {
        itemKind: 'APPARATUS' as const,
        itemId: catalog.apparatusId,
        unitId: catalog.group?.groupId ?? catalog.apparatusId,
        code: catalog.group?.code ?? catalog.code,
        catalogCode: catalog.code,
        name: catalog.name,
        category: catalog.category,
        // Existing counts stay for older callers and the semester-items API.
        startQuantity: totalQuantity(startBuckets),
        endQuantity: totalQuantity(endBuckets),
        // Book count is the honest opening: it includes pieces already missing
        // before the semester, so the end formula does not double-count them.
        startBookQuantity,
        endOfSem,
        addedQuantity: added,
        startAvailable: startBuckets.available,
        endAvailable: endBuckets.available,
        endDamaged,
        endMissing,
        endRetired,
        endBorrowed,
        currentQuantity: totalQuantity(current),
        borrowedQuantity: borrowed,
        returnedQuantity: returned,
        damagedQuantity: damaged,
        missingQuantity: missing,
        periodCounts: borrowedPeriods,
        status: groupStatus(current, catalog.disposable),
      };
    })
    .filter(
      (row) =>
        !search ||
        row.name.toLowerCase().includes(search) ||
        row.code.toLowerCase().includes(search) ||
        row.catalogCode.toLowerCase().includes(search) ||
        row.category.toLowerCase().includes(search),
    )
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  return {
    start: start.toISOString(),
    end: end.toISOString(),
    asOf: asOf?.toISOString() ?? null,
    semester,
    periodLabels,
    totalGroups: rows.length,
    totalStart: rows.reduce((sum, row) => sum + row.startQuantity, 0),
    totalEnd: rows.reduce((sum, row) => sum + row.endQuantity, 0),
    totalStartBook: rows.reduce((sum, row) => sum + row.startBookQuantity, 0),
    totalEndOfSem: rows.reduce((sum, row) => sum + row.endOfSem, 0),
    totalAdded: rows.reduce((sum, row) => sum + row.addedQuantity, 0),
    totalEndDamaged: rows.reduce((sum, row) => sum + row.endDamaged, 0),
    totalEndMissing: rows.reduce((sum, row) => sum + row.endMissing, 0),
    totalEndRetired: rows.reduce((sum, row) => sum + row.endRetired, 0),
    totalEndBorrowed: rows.reduce((sum, row) => sum + row.endBorrowed, 0),
    totalBorrowed: rows.reduce((sum, row) => sum + row.borrowedQuantity, 0),
    totalReturned: rows.reduce((sum, row) => sum + row.returnedQuantity, 0),
    totalDamaged: rows.reduce((sum, row) => sum + row.damagedQuantity, 0),
    totalMissing: rows.reduce((sum, row) => sum + row.missingQuantity, 0),
    items: rows,
  };
}
