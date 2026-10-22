// Mirror of backend contracts (server/src/types/domain.ts + response envelope).
// Frontend types follow the API; backend validation stays authoritative.
export type Role = 'ADMIN' | 'STAFF';
export type UnitStatus =
  | 'AVAILABLE'
  | 'BORROWED'
  | 'MAINTENANCE'
  | 'DAMAGED'
  | 'LOST'
  | 'RETIRED';
export type Condition = 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING';
// One BorrowingTransaction is exactly one physical item. Partial returns are a
// batch-level rollup, so an item transaction can only be open or settled.
export type TxnStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type BatchStatus = 'ACTIVE' | 'PARTIALLY_RETURNED' | 'COMPLETED' | 'CANCELLED';
/**
 * INDIVIDUAL mints one coded unit per physical piece. QUANTITY tracks a stock
 * balance and is not built yet, so the picker offers it disabled rather than
 * letting staff register stock the borrowing flow cannot express.
 */
export type TrackingType = 'INDIVIDUAL' | 'QUANTITY';

/** Which registry a lendable item belongs to. */
export type ItemKind = 'EQUIPMENT' | 'APPARATUS';

/**
 * A catalog has no status of its own — this is the rollup across its units.
 * EMPTY is the normal state right after registering a name, before any items
 * have been added to it.
 */
export type CatalogStatus = UnitStatus | 'EMPTY';

/** One physical item: the thing that carries a barcode label and gets borrowed. */
export interface RegistryUnit {
  unitId: string;
  code: string;
  serialNumber?: string;
  status: UnitStatus;
  condition: Condition;
  notes?: string;
  createdAt: string;
}

/** Per-status counts across a catalog's units. `total` is the stock on hand. */
export interface UnitTally {
  total: number;
  available: number;
  borrowed: number;
  maintenance: number;
  damaged: number;
  lost: number;
  retired: number;
}

export interface ApiOk<T> { success: true; data: T; message?: string }
export interface ApiPage<T> { success: true; data: T[]; pagination: { page: number; limit: number; total: number; pages: number } }
export interface ApiErr { success: false; error: { code: string; message: string; details?: unknown } }

export interface AuthUser { id: string; fullName: string; idNumber: string; email?: string; role: Role }

// Laboratory EQUIPMENT CATALOG — a named batch of instruments and machines
// (microscope, centrifuge, micropipette, analytical balance). Catalog code is
// EQG-####; each item in `units` has its own EQ-#### and barcode label. No category.
export interface Equipment {
  equipmentId: string; code: string; name: string; description?: string; notes?: string;
  units: RegistryUnit[];
  active: boolean; archivedAt?: string; createdAt: string;
}

// Laboratory APPARATUS CATALOG — a named batch of containers and tools (beaker,
// test tube, flask). Catalog code is APPG-####; item codes use the category
// prefix (BA-0001, CA-0001). Peer of Equipment: it has no parent equipment.
export interface Apparatus {
  apparatusId: string; code: string;
  /** Authority: must resolve to a live ApparatusCategory row. Never free text. */
  categoryId: string;
  /** Name snapshot of categoryId, so listing and searching stay one query. */
  category: string;
  trackingMethod: TrackingType;
  name: string; description?: string; notes?: string;
  units: RegistryUnit[]; createdAt: string;
}

/** The controlled apparatus category vocabulary. Equipment has none. */
export interface ApparatusCategory {
  categoryId: string;
  name: string;
  /** Two-letter prefix for apparatus item barcodes, e.g. BA for Biology. */
  codePrefix: string;
  description?: string;
  active: boolean;
}

// One row of the combined inventory list: one physical item with a printable barcode.
export interface InventoryItem {
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  code: string;
  catalogCode: string;
  name: string;
  category?: string;
  categoryId?: string;
  trackingMethod?: TrackingType;
  description?: string;
  notes?: string;
  serialNumber?: string;
  status: UnitStatus;
  condition: Condition;
  active: boolean;
  archivedAt?: string;
  createdAt: string;
}

export interface Borrower {
  borrowerType: 'STUDENT' | 'FACULTY'; studentId: string; fullName: string;
  course?: string; yearLevel?: string;
  college: string; instructor?: string;
}

/** One physical item on one transaction. Each borrow line becomes its own TXN. */
export interface BorrowingItem {
  itemKind: ItemKind; itemId: string; unitId: string;
  code: string; catalogCode: string; name: string;
  conditionBefore: Condition; notes?: string;
}

/** The parent batch, trimmed to what a transaction read needs to show. */
export interface BorrowBatchSummary {
  batchId: string; borrowedAt: string; expectedReturnAt: string; itemCount: number;
}

export interface BorrowBatchRecord extends BorrowBatchSummary {
  borrower: Borrower; processedBy: string;
}

export interface BorrowingTransaction {
  transactionId: string; batchId: string; borrower: Borrower; item: BorrowingItem;
  borrowedAt: string; expectedReturnAt: string; returnedAt?: string;
  status: TxnStatus; processedBy: string;
  /** Staff name, resolved on a single-transaction read; absent on list responses. */
  processedByName?: string | null;
  /** Present on a single-transaction read; absent on list responses. */
  batch?: BorrowBatchSummary | null;
}

export interface BorrowBatch extends BorrowBatchRecord {
  status: BatchStatus;
  transactions: BorrowingTransaction[];
}

// What a barcode scan resolves to: the catalog it belongs to, plus the exact unit.
interface ScannedCommon {
  unitId: string;
  code: string;
  catalogCode: string;
  name: string;
  serialNumber?: string;
  status: UnitStatus;
  condition: Condition;
  availableUnits: number;
  totalUnits: number;
}

export interface ScannedEquipment extends ScannedCommon {
  equipmentId: string;
  active: boolean;
}

export interface ScannedApparatus extends ScannedCommon {
  apparatusId: string;
}

export interface BarcodeLookup {
  kind: ItemKind;
  equipment: ScannedEquipment | null;
  apparatus: ScannedApparatus | null;
  borrowable: boolean;
  retired: boolean;
}

/** Returns-desk result: the scanned item plus its newest loan record, if any. */
export interface ReturnLookup {
  item: BarcodeLookup;
  latestTransaction: {
    transactionId: string;
    status: TxnStatus;
    returnedAt: string | null;
  } | null;
}

export interface SyncCollectionCount {
  collection: string;
  pending: number;
}

export type SyncPhase =
  | 'IDLE'
  | 'CONNECTING'
  | 'PUSHING'
  | 'PULLING'
  | 'DONE'
  | 'ERROR'
  | 'DISABLED'
  | 'NOT_CONFIGURED';

export interface SyncStatus {
  configured: boolean;
  enabled: boolean;
  online: boolean;
  syncing: boolean;
  phase: SyncPhase;
  pending: number;
  pendingByCollection: SyncCollectionCount[];
  conflicts: number;
  lastSync: number | null;
  lastAttempt: number | null;
  lastPushAt: number | null;
  lastPullAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  batchSize: number;
  intervalMs: number;
  cloudUrl: string | null;
}
