// Shared domain literals — single source of truth for statuses across models/services.
export type Role = 'ADMIN' | 'STAFF';

/**
 * How a registry line is tracked. INDIVIDUAL keeps one coded unit per physical
 * piece (equipment). QUANTITY keeps one group barcode and a stock balance
 * (apparatus). Apparatus is always QUANTITY; INDIVIDUAL remains readable for
 * legacy records.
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
// A transaction covers one equipment unit or an apparatus quantity and stays
// active until all its pieces are returned. The batch supplies the rollup.
export type TxnStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type BatchStatus = 'ACTIVE' | 'PARTIALLY_RETURNED' | 'COMPLETED' | 'CANCELLED';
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
  /** Faculty only; students keep course/yearLevel. */
  department?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: { userId: string; role: Role; idNumber: string };
    }
  }
}
export {};
