// Shared bits for the active-borrowings list. Mirrors components/users/types.ts so
// the two list pages read as one system.
export type BorrowSortField = 'borrower' | 'idNumber' | 'college' | 'transaction' | 'item' | 'due';
export type BorrowSortOrder = 'asc' | 'desc';
export type BorrowScope = 'ALL' | 'ACTIVE' | 'OVERDUE' | 'RETURNED';

export const PAGE_SIZES = [10, 25, 50, 100];