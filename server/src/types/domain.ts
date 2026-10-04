// Shared domain literals — single source of truth for statuses across models/services.
export type Role = 'ADMIN' | 'STAFF';
export type TrackingType = 'INDIVIDUAL';
export type UnitStatus = 'AVAILABLE' | 'BORROWED' | 'MAINTENANCE' | 'DAMAGED' | 'LOST' | 'RETIRED';
export type Condition = 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING';
export type TxnStatus = 'ACTIVE' | 'PARTIALLY_RETURNED' | 'COMPLETED' | 'CANCELLED';
export type BorrowerType = 'STUDENT' | 'FACULTY';
export type MovementType =
  | 'INITIAL_STOCK' | 'BORROW' | 'RETURN' | 'DAMAGED' | 'LOST' | 'ADJUSTMENT' | 'RETIRED';
export type SyncOpStatus = 'PENDING' | 'PROCESSING' | 'SYNCED' | 'FAILED' | 'CONFLICT';

export interface BorrowerSnapshot {
  borrowerType: BorrowerType;
  fullName: string;
  institutionalIdNumber: string;
  courseOrProgram?: string;
  department: string;
  contactInfo?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: { userId: string; role: Role; username: string };
    }
  }
}
export {};
