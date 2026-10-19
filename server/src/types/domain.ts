// Shared domain literals — single source of truth for statuses across models/services.
export type Role = 'ADMIN' | 'STAFF';

/**
 * How an apparatus catalog is tracked. INDIVIDUAL mints one coded unit per
 * physical piece. QUANTITY tracks a stock balance instead of per-unit codes and
 * is not implemented yet: the picker offers it disabled rather than letting
 * staff register stock the borrowing flow cannot express.
 */
export type TrackingType = 'INDIVIDUAL' | 'QUANTITY';
export const TRACKING_TYPES: TrackingType[] = ['INDIVIDUAL', 'QUANTITY'];
export type UnitStatus =
  | 'AVAILABLE'
  | 'BORROWED'
  | 'MAINTENANCE'
  | 'DAMAGED'
  | 'LOST'
  | 'RETIRED';
export type Condition = 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING';
export type TxnStatus = 'ACTIVE' | 'PARTIALLY_RETURNED' | 'COMPLETED' | 'CANCELLED';
export type BorrowerType = 'STUDENT' | 'FACULTY';
export type MovementType =
  | 'INITIAL_STOCK' | 'BORROW' | 'RETURN' | 'DAMAGED' | 'LOST' | 'ADJUSTMENT' | 'RETIRED';
export type SyncOpStatus = 'PENDING' | 'PROCESSING' | 'SYNCED' | 'FAILED' | 'CONFLICT';

export interface BorrowerSnapshot {
  borrowerType: BorrowerType;
  studentId: string;
  fullName: string;
  course?: string;
  yearLevel?: string;
  college: string;
  instructor?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: { userId: string; role: Role; idNumber: string };
    }
  }
}
export {};
