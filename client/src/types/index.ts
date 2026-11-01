// Mirror of backend contracts (server/src/types/domain.ts + response envelope).
// Frontend types follow the API; backend validation stays authoritative.
export type Role = 'ADMIN' | 'STAFF';

/** Mirror of server USER_POSITIONS; the server validates the value. */
export const USER_POSITIONS = [
  'Administrative Aide I',
  'Administrative Aide II',
  'Administrative Aide III',
  'Administrative Aide IV',
  'Administrative Aide V',
  'Administrative Aide VI',
] as const;
export type UserPosition = (typeof USER_POSITIONS)[number];
export type UnitStatus =
  | 'AVAILABLE'
  | 'BORROWED'
  | 'MAINTENANCE'
  | 'DAMAGED'
  | 'LOST'
  | 'RETIRED';
export type Condition = 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING';
// A transaction covers one registry line: one equipment unit or a counted
// apparatus quantity. It stays active until every piece in that line is
// returned, so partial returns are per transaction as well as per batch.
export type TxnStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type BatchStatus = 'ACTIVE' | 'PARTIALLY_RETURNED' | 'COMPLETED' | 'CANCELLED';
/**
 * Equipment is tracked INDIVIDUAL: one coded unit per physical piece. Apparatus
 * is QUANTITY: one group/container with one barcode and a stock balance.
 */
export type TrackingType = 'INDIVIDUAL' | 'QUANTITY';

/** University-defined term. Dates decide whether it is upcoming, active or closed. */
export type SemesterTerm = '1ST' | '2ND' | 'SUMMER';
export type SemesterStatus = 'UPCOMING' | 'ACTIVE' | 'CLOSED';

export interface Semester {
  semesterId: string;
  term: SemesterTerm;
  academicYear: string;
  label: string;
  startDate: string;
  endDate: string;
  status: SemesterStatus;
  createdBy: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Which registry a lendable item belongs to. */
export type ItemKind = 'EQUIPMENT' | 'APPARATUS';

/**
 * A catalog has no status of its own — this is the rollup across its units.
 * EMPTY is the normal state right after registering a name, before any items
 * have been added to it.
 */
export type CatalogStatus = UnitStatus | 'EMPTY' | 'PENDING_VERIFICATION' | 'DISPOSABLE';

export type QuantityBucket =
  | 'pending'
  | 'available'
  | 'borrowed'
  | 'damaged'
  | 'maintenance'
  | 'missing'
  | 'retired';

export type QuantityBuckets = Record<QuantityBucket, number>;

/** The one embedded group that an apparatus catalog lends. */
export interface ApparatusGroup {
  groupId: string;
  code: string;
  quantities: QuantityBuckets;
  openingVerifiedAt?: string;
  openingVerifiedBy?: string;
  semesterSnapshots: {
    label: string;
    startAt: string;
    endAt: string;
    startQuantity: number;
    endQuantity: number;
    capturedAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

/** One physical item: the thing that carries a barcode label and gets borrowed. */
export interface RegistryUnit {
  unitId: string;
  code: string;
  serialNumber?: string;
  status: UnitStatus;
  condition: Condition;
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

export interface AuthUser { id: string; fullName: string; idNumber: string; email?: string; role: Role; position?: UserPosition; active?: boolean; approvalPending?: boolean }

// Laboratory EQUIPMENT CATALOG — a named batch of instruments and machines
// (microscope, centrifuge, micropipette, analytical balance). Catalog code is
// EQG-####; each item in `units` has its own EQ-#### and barcode label. Category
// is optional and shares the apparatus vocabulary.
export interface Equipment {
  equipmentId: string; code: string; name: string; description?: string;
  categoryId?: string; category?: string; supplier?: string; dateIn?: string;
  units: RegistryUnit[];
  active: boolean; archivedAt?: string; createdAt: string;
}

// Laboratory APPARATUS CATALOG — containers and tools (beaker, test tube,
// flask). Catalog code is APPG-####; the single group code uses the category
// prefix (BA-0001, CA-0001). Peer of Equipment: it has no parent equipment.
export interface Apparatus {
  apparatusId: string; code: string;
  /** Authority: must resolve to a live ApparatusCategory row. Never free text. */
  categoryId: string;
  /** Name snapshot of categoryId, so listing and searching stay one query. */
  category: string;
  trackingMethod: TrackingType;
  name: string; description?: string;
  unitLabel?: string; supplier?: string; dateIn?: string;
  /** Single-use stock: consumed, never borrowed or returned. */
  disposable?: boolean;
  group: ApparatusGroup;
  createdAt: string;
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

// One row of the combined inventory list. Equipment rows are one physical item;
// apparatus rows are one group with a quantity balance and one printable barcode.
export interface InventoryItem {
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  code: string;
  catalogCode: string;
  name: string;
  category?: string;
  categoryId?: string;
  unitLabel?: string;
  supplier?: string;
  dateIn?: string;
  trackingMethod?: TrackingType;
  description?: string;
  serialNumber?: string;
  status: CatalogStatus;
  /** Apparatus only: single-use stock that cannot be borrowed. */
  disposable?: boolean;
  condition: Condition;
  active: boolean;
  archivedAt?: string;
  createdAt: string;
  quantity: number;
  totalQuantity: number;
  availableQuantity: number;
  borrowedQuantity: number;
  pendingQuantity?: number;
  quantities: QuantityBuckets;
  openingVerified?: boolean;
  openingVerifiedAt?: string | null;
}

export interface Borrower {
  borrowerType: 'STUDENT' | 'FACULTY'; studentId: string; fullName: string;
  course?: string; yearLevel?: string;
  college: string; instructor?: string;
  /** Faculty only; students keep course/year level instead. */
  department?: string;
}

/** One lendable line on one transaction. Apparatus lines carry a quantity. */
export interface BorrowingItem {
  itemKind: ItemKind; itemId: string; unitId: string;
  code: string; catalogCode: string; name: string;
  quantity: number;
  returnedQuantity: number;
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

// What a barcode scan resolves to: the catalog plus the unit/group it identifies.
interface ScannedCommon {
  unitId: string;
  code: string;
  catalogCode: string;
  name: string;
  serialNumber?: string;
  status: CatalogStatus;
  condition: Condition;
  quantity: number;
  availableQuantity: number;
  borrowedQuantity: number;
  totalQuantity: number;
  quantities: QuantityBuckets;
  availableUnits: number;
  totalUnits: number;
}

export interface ScannedEquipment extends ScannedCommon {
  equipmentId: string;
  active: boolean;
}

export interface ScannedApparatus extends ScannedCommon {
  apparatusId: string;
  category?: string;
  categoryId?: string;
  pendingQuantity?: number;
  openingVerified: boolean;
  disposable?: boolean;
}

export interface BarcodeLookup {
  kind: ItemKind | 'CHEMICAL';
  equipment: ScannedEquipment | null;
  apparatus: ScannedApparatus | null;
  chemical: Chemical | null;
  borrowable: boolean;
  retired: boolean;
}

/** A consumable chemical: one pooled stock balance, no return lifecycle. */
export type ChemicalForm = 'LIQUID' | 'POWDER';
export type ChemicalUnit = 'ML' | 'G';

export interface Chemical {
  chemicalId: string;
  /** CHM-#### — one barcode per chemical, scanned at usage time. */
  code: string;
  name: string;
  specification?: string;
  form: ChemicalForm;
  unit: ChemicalUnit;
  /** Bottle, pack, jar, sachet... */
  packageLabel: string;
  /** mL or g in one package. */
  packageSize: number;
  /** mL or g currently on hand. */
  remainingAmount: number;
  approximatePackages: number;
  casNumber?: string;
  supplier?: string;
  dateIn?: string;
  expirationDate?: string;
  active: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChemicalTxnLine {
  chemicalId: string;
  code: string;
  name: string;
  form: ChemicalForm;
  unit: ChemicalUnit;
  amount: number;
  direction: 'IN' | 'OUT';
  balanceBefore: number;
  balanceAfter: number;
}

export interface ChemicalTransaction {
  transactionId: string;
  type: 'USE' | 'RECEIVE' | 'ADJUST';
  borrower?: Borrower;
  purpose?: string;
  reason?: string;
  notes?: string;
  lines: ChemicalTxnLine[];
  processedBy: string;
  processedByName?: string | null;
  timestamp: string;
}

export interface ReturnTransactionView {
  transactionId: string;
  status: TxnStatus;
  returnedAt: string | null;
  borrowedAt: string | null;
  expectedReturnAt: string | null;
  borrowerName: string | null;
  borrowerId: string | null;
  quantity: number;
  returnedQuantity: number;
  remainingQuantity: number;
}

/** Returns-desk result: the scanned item plus its newest loan record, if any. */
export interface ReturnLookup {
  item: BarcodeLookup;
  latestTransaction: ReturnTransactionView | null;
  /** Every open loan for an apparatus group; equipment has at most one. */
  activeTransactions: ReturnTransactionView[];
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
  | 'BACKING_UP'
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
