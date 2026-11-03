import type { BatchStatus, TxnStatus, UnitStatus, CatalogStatus } from '../types';

// Status → badge vocabulary. Text + icon always; never color alone.
export const UNIT_STATUS_META: Record<UnitStatus, { label: string; classes: string; borrowable: boolean; hint: string }> = {
  AVAILABLE: { label: 'Available', classes: 'bg-green-100 text-green-800', borrowable: true, hint: '' },
  BORROWED: { label: 'Borrowed', classes: 'bg-blue-100 text-blue-800', borrowable: false, hint: 'Currently out on loan.' },
  MAINTENANCE: { label: 'Maintenance', classes: 'bg-amber-100 text-amber-800', borrowable: false, hint: 'Under maintenance — cannot be borrowed.' },
  DAMAGED: { label: 'Damaged', classes: 'bg-red-100 text-red-800', borrowable: false, hint: 'Reported damaged — cannot be borrowed.' },
  LOST: { label: 'Lost', classes: 'bg-red-100 text-red-800', borrowable: false, hint: 'Reported missing.' },
  RETIRED: { label: 'Retired', classes: 'bg-slate-200 text-slate-600', borrowable: false, hint: 'Retired — its barcode no longer allows borrowing.' },
};

// A catalog row reports the rollup across its units, and EMPTY is the normal
// state between registering a name and adding the first items to it.
export const CATALOG_STATUS_META: Record<CatalogStatus, { label: string; classes: string }> = {
  ...Object.fromEntries(
    Object.entries(UNIT_STATUS_META).map(([k, v]) => [k, { label: v.label, classes: v.classes }]),
  ) as Record<UnitStatus, { label: string; classes: string }>,
  EMPTY: { label: 'No items yet', classes: 'bg-slate-100 text-slate-500' },
  PENDING_VERIFICATION: { label: 'Awaiting count check', classes: 'bg-amber-100 text-amber-900' },
  DISPOSABLE: { label: 'Disposable', classes: 'bg-violet-100 text-violet-800' },
};

export const TXN_STATUS_META: Record<TxnStatus, { label: string; classes: string }> = {
  ACTIVE: { label: 'Borrowed', classes: 'bg-amber-100 text-amber-900' },
  COMPLETED: { label: 'Returned', classes: 'bg-blue-100 text-blue-800' },
  CANCELLED: { label: 'Cancelled', classes: 'bg-slate-200 text-slate-600' },
};

// The batch rollup adds the one status an item can never have on its own.
export const BATCH_STATUS_META: Record<BatchStatus, { label: string; classes: string }> = {
  ...TXN_STATUS_META,
  PARTIALLY_RETURNED: { label: 'Partially returned', classes: 'bg-orange-100 text-orange-800' },
};

// Borrower vocabulary. Hard-coded because it mirrors the university's academic
// structure, not lab inventory — unlike apparatus categories, which live in the
// database because staff can add to them at runtime.
export const COLLEGES = [
  'College of Business',
  'College of Technologies',
  'College of Nursing',
  'College of Arts and Science',
  'College of Law',
  'College of Public Administration',
  'College of Education',
] as const;
export const DEFAULT_COLLEGE = COLLEGES[0];

export const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year'] as const;

// Backend code → staff-friendly sentence. Raw codes/stacks never reach the screen.
export const ERROR_MESSAGES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: 'Incorrect email or password.',
  AUTH_ACCOUNT_DISABLED: 'This account is disabled. Contact the administrator.',
  AUTH_ACCOUNT_PENDING: 'Your account is waiting for administrator approval.',
  AUTH_CURRENT_PASSWORD_INVALID: 'Current password is incorrect.',
  SETUP_REQUIRED: 'Complete the administrator setup before creating an account.',
  SETUP_ALREADY_COMPLETED: 'Setup has already been completed. Sign in instead.',
  RATE_LIMITED: 'Too many attempts. Please wait a few minutes and try again.',
  USER_CANNOT_DISABLE_SELF: 'You cannot disable your own account.',
  USER_LAST_ADMIN: 'This is the last active admin — it cannot be disabled.',
  USER_CANNOT_CHANGE_OWN_ROLE: 'You cannot change your own role.',
  USER_CANNOT_RESET_OWN_PASSWORD: 'Use Settings → Change password for your own account.',
  EQUIPMENT_UNAVAILABLE: 'That item is currently unavailable.',
  EQUIPMENT_NOT_FOUND: 'That item is no longer in the inventory.',
  CHEMICAL_NOT_FOUND: 'That chemical is no longer in the inventory.',
  CHEMICAL_INACTIVE: 'That chemical is archived and cannot be used or restocked.',
  INSUFFICIENT_STOCK: 'There is not enough stock remaining for that amount.',
  APPARATUS_CATEGORY_INVALID: 'That category is not in the list. Ask an administrator to add it.',
  SEMESTER_NOT_FOUND: 'That semester no longer exists.',
  SEMESTER_REQUIRED: 'Create a semester that covers today before recording a borrowing.',
  SEMESTER_OVERLAP: 'Those dates overlap another semester.',
  SEMESTER_HAS_BORROWS: 'Borrowing records depend on these dates, so the semester cannot be changed that way.',
  SEMESTER_NOT_STARTED: 'That semester has not started yet.',
  INVALID_QUANTITY: 'The number of items is invalid.',
  RETURN_EXCEEDS_BORROWED: 'Return quantity exceeds the outstanding quantity.',
  TRANSACTION_NOT_FOUND: 'Transaction not found.',
  BATCH_NOT_FOUND: 'Borrow batch not found.',
  INVALID_BARCODE: 'That code is not an item label. Scan the barcode sticker on the item itself.',
  FORBIDDEN: 'You do not have permission to do that.',
  SYNC_FAILED: 'Saved locally — cloud synchronization is pending.',
  BACKUP_INVALID: 'That file is not a valid LabTrack backup.',
  BACKUP_UNSUPPORTED: 'That backup was made by a different version of LabTrack.',
  BACKUP_TOO_LARGE: 'That backup is too large to restore here.',
  BACKUP_UNUSABLE: 'That backup has no usable administrator account, so restoring it would lock you out.',
  BACKUP_RESTORE_FAILED: 'The backup could not be restored. Your existing data was not changed.',
  VALIDATION_ERROR: 'Please check the highlighted fields.',
};
export const friendlyError = (code?: string, fallback?: string) =>
  (code && ERROR_MESSAGES[code]) || fallback || 'Something went wrong. Please try again.';
