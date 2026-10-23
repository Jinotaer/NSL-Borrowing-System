import type { BatchStatus, BorrowingTransaction, TxnStatus } from '../types';

type TxnState = {
  status: TxnStatus;
  item?: Pick<BorrowingTransaction['item'], 'quantity' | 'returnedQuantity'>;
};

/**
 * A settled transaction is history, not a return job. The server status is the
 * authority; the outstanding count below is a mirror of it.
 */
export function isTransactionSettled(transaction: TxnState | null | undefined): boolean {
  if (!transaction) return false;
  return transaction.status === 'COMPLETED' || transaction.status === 'CANCELLED';
}

/** Only an active registry transaction may be handed back. */
export function canProcessReturn(transaction: TxnState | null | undefined): boolean {
  return !!transaction && transaction.status === 'ACTIVE';
}

/** Pieces still out on one transaction: quantity minus everything returned. */
export function outstandingUnits(transaction: TxnState | null | undefined): number {
  if (!transaction || transaction.status !== 'ACTIVE') return 0;
  const quantity = transaction.item?.quantity ?? 1;
  const returned = transaction.item?.returnedQuantity ?? 0;
  return Math.max(0, quantity - returned);
}

/**
 * Roll a batch's child statuses into the receipt-level label. The server
 * computes the same value on read; this mirror keeps the client honest when a
 * response is missing the derived field.
 */
export function batchStatusOf(statuses: TxnStatus[]): BatchStatus {
  if (statuses.length === 0) return 'CANCELLED';
  if (statuses.every((s) => s === 'CANCELLED')) return 'CANCELLED';
  if (statuses.every((s) => s === 'COMPLETED')) return 'COMPLETED';
  if (statuses.some((s) => s === 'COMPLETED')) return 'PARTIALLY_RETURNED';
  return 'ACTIVE';
}

export function batchStatusOfTransactions(transactions: TxnState[]): BatchStatus {
  return batchStatusOf(transactions.map((t) => t.status));
}
