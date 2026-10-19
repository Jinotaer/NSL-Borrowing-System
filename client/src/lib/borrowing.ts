import type { BorrowingItem, BorrowingTransaction } from '../types';

type ReturnLine = Pick<BorrowingItem, 'quantity' | 'returnedQuantity'>;
type ReturnState = Pick<BorrowingTransaction, 'status'> & { items: ReturnLine[] };

/** What is still out for one borrowed unit. */
export function outstandingQuantity(item: ReturnLine): number {
  return Math.max(0, item.quantity - (item.returnedQuantity || 0));
}

/** Total physical units still outstanding on a transaction. */
export function outstandingUnits(transaction: { items: ReturnLine[] } | null | undefined): number {
  return transaction?.items.reduce((sum, item) => sum + outstandingQuantity(item), 0) ?? 0;
}

/**
 * A settled transaction is history, not a return job. The server status is the
 * authority; the outstanding count is a fallback for a stale/incomplete record.
 */
export function isTransactionSettled(transaction: ReturnState | null | undefined): boolean {
  if (!transaction) return false;
  return (
    transaction.status === 'COMPLETED' ||
    transaction.status === 'CANCELLED' ||
    outstandingUnits(transaction) === 0
  );
}

/** Only an open transaction with units still out may offer the return flow. */
export function canProcessReturn(transaction: ReturnState | null | undefined): boolean {
  if (!transaction) return false;
  return (
    (transaction.status === 'ACTIVE' || transaction.status === 'PARTIALLY_RETURNED') &&
    outstandingUnits(transaction) > 0
  );
}

/** Remaining units after the just-submitted return, without re-reading stale cache. */
export function remainingAfterReturn(
  transaction: { items: ReturnLine[] } | null | undefined,
  returnedNow: number,
): number {
  return Math.max(0, outstandingUnits(transaction) - Math.max(0, returnedNow));
}
