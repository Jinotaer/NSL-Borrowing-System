// Mirror of backend contracts (server/src/types/domain.ts + response envelope).
// Frontend types follow the API; backend validation stays authoritative.
export type Role = 'ADMIN' | 'STAFF';
export type TrackingType = 'INDIVIDUAL';
export type UnitStatus = 'AVAILABLE' | 'BORROWED' | 'MAINTENANCE' | 'DAMAGED' | 'LOST' | 'RETIRED';
export type Condition = 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING';
export type TxnStatus = 'ACTIVE' | 'PARTIALLY_RETURNED' | 'COMPLETED' | 'CANCELLED';

export interface ApiOk<T> { success: true; data: T; message?: string }
export interface ApiErr { success: false; error: { code: string; message: string; details?: unknown } }

export interface AuthUser { id: string; fullName: string; username: string; email?: string; role: Role }

export interface Equipment {
  equipmentId: string; code: string; name: string; description?: string;
  category: string; trackingType: TrackingType; totalQuantity: number;
  active: boolean; createdAt: string;
}
export interface EquipmentUnit {
  unitId: string; equipmentId: string; qrCode: string; serialNumber?: string;
  status: UnitStatus; condition: Condition; notes?: string;
}
export interface Borrower {
  borrowerType: 'STUDENT' | 'FACULTY'; fullName: string;
  institutionalIdNumber: string; courseOrProgram?: string;
  department: string; contactInfo?: string;
}
export interface BorrowingItem {
  equipmentId: string; unitId?: string; qrCode?: string; quantity: number;
  conditionBefore: Condition; notes?: string; returnedQuantity: number;
}
export interface BorrowingTransaction {
  transactionId: string; borrower: Borrower; items: BorrowingItem[];
  borrowedAt: string; expectedReturnAt: string; returnedAt?: string;
  status: TxnStatus; processedBy: string;
}
export interface SyncStatus { pending: number; failed: number; conflict: number; lastSync: string | null; cloudConfigured: boolean }
