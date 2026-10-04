import type { TxnStatus, UnitStatus } from '../types';

// Status → badge vocabulary. Text + icon always; never color alone.
export const UNIT_STATUS_META: Record<UnitStatus, { label: string; classes: string; borrowable: boolean; hint: string }> = {
  AVAILABLE: { label: 'Available', classes: 'bg-green-100 text-green-800', borrowable: true, hint: '' },
  BORROWED: { label: 'Borrowed', classes: 'bg-blue-100 text-blue-800', borrowable: false, hint: 'Currently out on loan.' },
  MAINTENANCE: { label: 'Maintenance', classes: 'bg-amber-100 text-amber-800', borrowable: false, hint: 'Under maintenance — cannot be borrowed.' },
  DAMAGED: { label: 'Damaged', classes: 'bg-red-100 text-red-800', borrowable: false, hint: 'Reported damaged — cannot be borrowed.' },
  LOST: { label: 'Lost', classes: 'bg-red-100 text-red-800', borrowable: false, hint: 'Reported missing.' },
  RETIRED: { label: 'Retired', classes: 'bg-slate-200 text-slate-600', borrowable: false, hint: 'Retired — QR no longer allows borrowing.' },
};

export const TXN_STATUS_META: Record<TxnStatus, { label: string; classes: string }> = {
  ACTIVE: { label: 'Active', classes: 'bg-blue-100 text-blue-800' },
  PARTIALLY_RETURNED: { label: 'Partially returned', classes: 'bg-amber-100 text-amber-800' },
  COMPLETED: { label: 'Completed', classes: 'bg-green-100 text-green-800' },
  CANCELLED: { label: 'Cancelled', classes: 'bg-slate-200 text-slate-600' },
};

// Backend code → staff-friendly sentence. Raw codes/stacks never reach the screen.
export const ERROR_MESSAGES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: 'Incorrect email or password.',
  AUTH_ACCOUNT_DISABLED: 'This account is disabled. Contact the administrator.',
  AUTH_RESET_CODE_INVALID: 'Incorrect reset code. Check the code and try again.',
  AUTH_RESET_CODE_EXPIRED: 'This code has expired. Request a new one.',
  AUTH_RESET_TOO_MANY_ATTEMPTS: 'Too many wrong attempts. Request a new code.',
  USER_CANNOT_DISABLE_SELF: 'You cannot disable your own account.',
  USER_LAST_ADMIN: 'This is the last active admin — it cannot be disabled.',
  USER_CANNOT_CHANGE_OWN_ROLE: 'You cannot change your own role.',
  EMAIL_SEND_FAILED: 'Could not send the reset email. Try again later.',
  EQUIPMENT_UNAVAILABLE: 'This equipment is currently unavailable.',
  INVALID_QUANTITY: 'The requested quantity is invalid.',
  RETURN_EXCEEDS_BORROWED: 'Return quantity exceeds the outstanding quantity.',
  TRANSACTION_NOT_FOUND: 'Transaction not found.',
  INVALID_QR: 'Invalid QR format. Expected LT-UNIT-XXXXXX.',
  SYNC_FAILED: 'Saved locally — cloud synchronization is pending.',
  VALIDATION_ERROR: 'Please check the highlighted fields.',
};
export const friendlyError = (code?: string, fallback?: string) =>
  (code && ERROR_MESSAGES[code]) || fallback || 'Something went wrong. Please try again.';
