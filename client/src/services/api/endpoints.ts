import { apiClient, unwrap, unwrapPage } from './client';
import type {
  AuthUser, BorrowBatch, BorrowBatchRecord, BorrowingTransaction, Equipment, Apparatus,
  ApparatusCategory, InventoryItem, ItemKind, RegistryUnit, BarcodeLookup, SyncStatus, ReturnLookup,
  Semester, SemesterTerm, Chemical, ChemicalTransaction, Borrower, ChemicalUnit, ChemicalForm,
} from '../../types';

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

// A catalog is just the name — codes are server-generated (EQG-#### / APPG-####).
export type CatalogInput = {
  name: string;
  description?: string;
  supplier?: string;
  dateIn?: string;
};

// Equipment is registered per physical item, so the catalog and its first unit
// are created in the same request. Apparatus registers its one group and opening
// count in one request, then staff verify the count before it can be borrowed.
export type EquipmentCatalogInput = CatalogInput & {
  categoryId?: string;
  otherCategory?: string;
  otherCategoryPrefix?: string;
  initialUnit?: { serialNumber?: string; condition?: string };
};

export type ApparatusCatalogInput = CatalogInput & {
  categoryId: string;
  otherCategory?: string;
  otherCategoryPrefix?: string;
  unitLabel?: string;
  initialQuantity: number;
  condition?: string;
  disposable?: boolean;
};

// Adding stock to a catalog. `serials` is positional: index 0 belongs to the
// first item minted, index 1 to the second, and so on.
export type AddUnitsInput = {
  count: number;
  serials?: (string | undefined)[];
  condition?: string;
};

// Correcting one physical item. `targetKind` is the selected Registry: when it
// differs from the item's current registry the server mints a new catalog and
// unit code, so the old barcode stops resolving.
export type UpdateRegistryItemInput = {
  name: string;
  targetKind: ItemKind;
  serialNumber?: string;
  categoryId?: string;
  otherCategory?: string;
  otherCategoryPrefix?: string;
  supplier?: string;
  dateIn?: string;
  unitLabel?: string;
  disposable?: boolean;
};

export type UpdateRegistryItemResult = {
  moved: boolean;
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  code: string;
  catalogCode: string;
  name: string;
  serialNumber?: string;
  quantity?: number;
};

// Two peer registries. Equipment = instruments/machines (EQG-#### → EQ-####).
// Apparatus = containers/tools (APPG-#### → one category-prefixed group code).
export const equipmentApi = {
  list: (params?: Record<string, string | number>) =>
    unwrapPage<Equipment>(apiClient.get('/equipment', { params })),
  create: (body: EquipmentCatalogInput) => unwrap<Equipment>(apiClient.post('/equipment', body)),
  addUnits: (id: string, body: AddUnitsInput) =>
    unwrap<RegistryUnit[]>(apiClient.post(`/equipment/${id}/units`, body)),
  get: (equipmentId: string) => unwrap<Equipment>(apiClient.get(`/equipment/${equipmentId}`)),
  archive: (id: string) => unwrap<Equipment>(apiClient.patch(`/equipment/${id}/archive`)),
};

export const apparatusApi = {
  list: (params?: Record<string, string | number>) =>
    unwrapPage<Apparatus>(apiClient.get('/apparatus', { params })),
  create: (body: ApparatusCatalogInput) =>
    unwrap<Apparatus>(apiClient.post('/apparatus', body)),
  addUnits: (id: string, body: AddUnitsInput) =>
    unwrap<Apparatus>(apiClient.post(`/apparatus/${id}/units`, body)),
  verifyOpening: (id: string, body?: { condition?: string }) =>
    unwrap<Apparatus>(apiClient.post(`/apparatus/${id}/verify-opening`, body ?? {})),
  get: (apparatusId: string) => unwrap<Apparatus>(apiClient.get(`/apparatus/${apparatusId}`)),
};

// Both registries are merged as physical items, so every row can be borrowed
// and printed without accidentally sending a catalog code to the barcode endpoint.
export const inventoryItemsApi = {
  list: (params?: Record<string, string | number>) =>
    unwrapPage<InventoryItem>(apiClient.get('/inventory/items', { params })),
  updateUnit: (
    itemKind: ItemKind,
    itemId: string,
    unitId: string,
    body: UpdateRegistryItemInput,
  ) =>
    unwrap<UpdateRegistryItemResult>(
      apiClient.patch(`/inventory/items/${itemKind}/${itemId}/units/${unitId}`, body),
    ),
  lookupBarcode: (code: string) =>
    unwrap<BarcodeLookup>(apiClient.get(`/inventory/barcode/${encodeURIComponent(code)}`)),
  // The label endpoint sits behind authenticate + requireRole, so a plain
  // <img src="/api/..."> would 401 — the browser never sends our Bearer header.
  // Fetch as a blob through axios (which does attach it) and hand back an
  // object URL the caller must revoke.
  barcodeLabelBlobUrl: async (code: string): Promise<string> => {
    const res = await apiClient.get(`/inventory/barcode/${encodeURIComponent(code)}/label`, {
      responseType: 'blob',
    });
    return URL.createObjectURL(res.data as Blob);
  },
};

export type InventoryImportKind = 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL';

export interface InventoryImportFileInput {
  kind: InventoryImportKind;
  fileName: string;
  /** Base64 workbook bytes; the Electron bridge cannot send a binary body. */
  data: string;
  sheetName?: string;
}

export interface InventoryImportPreviewRow {
  rowNumber: number;
  name: string;
  category: string;
  quantity: string;
  supplier: string;
  dateIn: string;
  errors: string[];
}

export interface InventoryImportPreview {
  sheetName: string;
  sheetNames: string[];
  headers: Record<string, string>;
  ignoredHeaders: string[];
  rows: InventoryImportPreviewRow[];
  readyCount: number;
  errorCount: number;
}

export interface InventoryImportResult {
  created: number;
  labels: { code: string; name: string; serialNumber?: string }[];
  failed: { rowNumber: number; name: string; message: string }[];
}

export const inventoryImportApi = {
  preview: (body: InventoryImportFileInput) =>
    unwrap<InventoryImportPreview>(
      apiClient.post('/inventory/import/preview', body, { timeout: 0 }),
    ),
  commit: (body: InventoryImportFileInput) =>
    unwrap<InventoryImportResult>(
      apiClient.post('/inventory/import/commit', body, { timeout: 0 }),
    ),
  templateBlobUrl: async (kind: InventoryImportKind): Promise<string> => {
    const res = await apiClient.get('/inventory/import/template', {
      params: { kind },
      responseType: 'blob',
    });
    return URL.createObjectURL(res.data as Blob);
  },
};

// Consumables: one pooled stock balance per chemical, one barcode, no returns.
export type ChemicalInput = {
  name: string;
  specification?: string;
  form: 'LIQUID' | 'POWDER';
  packageLabel: string;
  packageSize: number;
  packageCount: number;
  casNumber?: string;
  supplier?: string;
  dateIn?: string;
  expirationDate?: string;
};

export type ChemicalUsageInput = {
  borrower: Borrower;
  purpose?: string;
  notes?: string;
  items: { chemicalId: string; amount: number }[];
};

export const chemicalApi = {
  list: (params?: Record<string, string | number>) =>
    unwrapPage<Chemical>(apiClient.get('/chemicals', { params })),
  get: (chemicalId: string) => unwrap<Chemical>(apiClient.get(`/chemicals/${chemicalId}`)),
  create: (body: ChemicalInput) => unwrap<Chemical>(apiClient.post('/chemicals', body)),
  update: (chemicalId: string, body: Partial<Omit<ChemicalInput, 'form' | 'packageCount'>>) =>
    unwrap<Chemical>(apiClient.patch(`/chemicals/${chemicalId}`, body)),
  archive: (chemicalId: string) =>
    unwrap<Chemical>(apiClient.patch(`/chemicals/${chemicalId}/archive`)),
  restore: (chemicalId: string) =>
    unwrap<Chemical>(apiClient.patch(`/chemicals/${chemicalId}/restore`)),
  receive: (chemicalId: string, body: { packageCount: number; packageSize?: number; notes?: string }) =>
    unwrap<{ chemical: Chemical; transaction: ChemicalTransaction }>(
      apiClient.post(`/chemicals/${chemicalId}/receive`, body),
    ),
  adjust: (
    chemicalId: string,
    body: { direction: 'IN' | 'OUT'; amount: number; reason: string; notes?: string },
  ) =>
    unwrap<{ chemical: Chemical; transaction: ChemicalTransaction }>(
      apiClient.post(`/chemicals/${chemicalId}/adjust`, body),
    ),
  use: (body: ChemicalUsageInput) =>
    unwrap<ChemicalTransaction>(apiClient.post('/chemical-usages', body)),
  usages: (params?: Record<string, string | number>) =>
    unwrapPage<ChemicalTransaction>(apiClient.get('/chemical-usages', { params })),
};

// Apparatus categories are a controlled vocabulary: everyone who registers
// apparatus reads it, only an ADMIN writes it.
export const apparatusCategoriesApi = {
  list: (includeInactive = false) =>
    unwrap<ApparatusCategory[]>(
      apiClient.get('/apparatus-categories', { params: includeInactive ? { includeInactive: 'true' } : undefined }),
    ),
  create: (body: { name: string; description?: string; codePrefix?: string }) =>
    unwrap<ApparatusCategory>(apiClient.post('/apparatus-categories', body)),
  deactivate: (id: string) =>
    unwrap<ApparatusCategory>(apiClient.patch(`/apparatus-categories/${id}/deactivate`)),
};

export const authApi = {
  // Public first-run probe. The router's SetupGate uses it before deciding
  // whether to show the one-time administrator form.
  setupStatus: () => unwrap<{ needsSetup: boolean }>(apiClient.get('/auth/setup-status')),
  setup: (body: { fullName: string; idNumber: string; email: string; password: string }) =>
    unwrap<{ token: string; user: AuthUser }>(apiClient.post('/auth/setup', body)),
  login: (email: string, password: string) =>
    unwrap<{ token: string; user: AuthUser }>(apiClient.post('/auth/login', { email, password })),
  register: (body: { fullName: string; idNumber: string; email: string; password: string }) =>
    unwrap<{ user: AuthUser; pendingApproval: boolean }>(apiClient.post('/auth/register', body)),
  me: () => unwrap<{ user: AuthUser }>(apiClient.get('/auth/me')),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    unwrap<unknown>(apiClient.post('/auth/change-password', body)),
  logout: () => unwrap(apiClient.post('/auth/logout')),
};

export const borrowingApi = {
  // One borrow action returns the batch receipt plus its per-item transactions.
  // A chemical-only checkout has no batch; chemical usage comes back as a CHT receipt.
  create: (body: unknown) =>
    unwrap<{
      batch: BorrowBatchRecord | null;
      transactions: BorrowingTransaction[];
      chemicalUsage: ChemicalTransaction | null;
    }>(apiClient.post('/borrowings', body)),
  get: (transactionId: string) =>
    unwrap<BorrowingTransaction>(apiClient.get(`/borrowings/${transactionId}`)),
  getBatch: (batchId: string) =>
    unwrap<BorrowBatch>(apiClient.get(`/borrowings/batches/${batchId}`)),
  lookupReturn: (code: string) =>
    unwrap<ReturnLookup>(apiClient.get(`/borrowings/return-lookup/${encodeURIComponent(code)}`)),
  active: () => unwrap<BorrowingTransaction[]>(apiClient.get('/borrowings/active')),
  overdue: () => unwrap<BorrowingTransaction[]>(apiClient.get('/borrowings/overdue')),
  returned: () => unwrap<BorrowingTransaction[]>(apiClient.get('/borrowings/returned')),
  returnItems: (transactionId: string, body: unknown) =>
    unwrap<unknown>(apiClient.post(`/borrowings/${transactionId}/returns`, body)),
};

export const inventoryApi = {
  overview: () =>
    unwrap<{ totalEquipment: number; totalApparatus: number; borrowedItems: number; activeTransactions: number }>(
      apiClient.get('/inventory/overview'),
    ),
  movements: (itemId: string, unitId?: string) =>
    unwrap<unknown[]>(
      apiClient.get(`/inventory/${itemId}/movements`, unitId ? { params: { unitId } } : undefined),
    ),
};

export interface MonthlyItemReportItem {
  itemKind: 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL';
  itemId: string;
  code: string;
  name: string;
  category?: string;
  /** Chemicals only: the amount unit, so columns can be labelled. */
  unit?: ChemicalUnit;
  form?: ChemicalForm;
  totalUnits: number;
  /** Borrow transactions in the selected month, or amount used for chemicals. */
  timesBorrowed: number;
  /** Pieces still out on loan. */
  activeCount: number;
  /** Pieces returned on completed transactions. */
  returnedCount: number;
  /** Pieces still out past their expected return date. */
  overdueCount: number;
  /** Borrow transactions per calendar month. */
  monthlyCounts: number[];
  /** Borrow transactions per week-of-month bucket. */
  weeklyCounts: [number, number, number, number, number];
  /** Borrow transactions in the selected year. */
  totalYearBorrows: number;
}

export interface MonthlyItemReport {
  year: number;
  month: number | null;
  semester: Semester | null;
  periodStart: string | null;
  periodEnd: string | null;
  totalItems: number;
  itemsBorrowed: number;
  totalBorrows: number;
  activeLoans: number;
  returnedLoans: number;
  overdueLoans: number;
  items: MonthlyItemReportItem[];
}

export type SemesterInput = {
  term: SemesterTerm;
  academicYear: string;
  startDate: string;
  endDate: string;
};

export const semesterApi = {
  list: () => unwrap<Semester[]>(apiClient.get('/semesters')),
  // No active semester is a normal pre-setup state, so this resolves to null.
  current: () => unwrap<Semester | null>(apiClient.get('/semesters/current')),
  create: (body: SemesterInput) => unwrap<Semester>(apiClient.post('/semesters', body)),
  update: (semesterId: string, body: Partial<SemesterInput>) =>
    unwrap<Semester>(apiClient.put(`/semesters/${semesterId}`, body)),
  remove: (semesterId: string) =>
    unwrap<{ semesterId: string }>(apiClient.delete(`/semesters/${semesterId}`)),
};

export const reportApi = {
  summary: () =>
    unwrap<{ totalEquipment: number; totalApparatus: number; activeTransactions: number; overdueTransactions: number }>(
      apiClient.get('/reports/summary'),
    ),
  mostBorrowed: () =>
    unwrap<{ itemKind: string; itemId: string; code: string; name: string; timesBorrowed: number; totalQty: number }[]>(
      apiClient.get('/reports/most-borrowed'),
    ),
  overdue: () => unwrap<BorrowingTransaction[]>(apiClient.get('/reports/overdue')),
  monthlyItems: (params: {
    year: number;
    month: number;
    kind?: string;
    search?: string;
    semesterId?: string;
  }) => unwrap<MonthlyItemReport>(apiClient.get('/reports/monthly-items', { params })),
  downloadMonthlyExcel: (params: {
    year: number;
    month?: number;
    kind?: string;
    scope?: 'MONTH' | 'SEMESTER';
    semesterId?: string;
    semesterStart?: string;
    semesterEnd?: string;
    /** Apparatus only: set false to keep the End of Sem column but leave it blank. */
    includeEndOfSem?: boolean;
    reviewedBy?: string;
  }) =>
    apiClient
      .get('/reports/monthly-items/excel', { params, responseType: 'blob' })
      .then((r) => new Blob([r.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })),
  // The three official BukSU inventory forms are rendered to PDF server-side.
  downloadInventoryPdf: (params: {
    kind: 'CHEMICAL' | 'APPARATUS' | 'EQUIPMENT';
    roomNo?: string;
    inspectionDate?: string;
    preparedBy?: string;
    approvedBy?: string;
  }) =>
    apiClient
      .get('/reports/inventory/pdf', { params, responseType: 'blob' })
      .then((r) => new Blob([r.data], { type: 'application/pdf' })),
  // Excel is generated server-side from stored records; renderer just downloads the blob.
  downloadHistory: () =>
    apiClient
      .get('/reports/borrowing-history', { responseType: 'blob' })
      .then((r) => new Blob([r.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })),
};

export const auditApi = {
  list: (params?: Record<string, string>) => unwrap<unknown[]>(apiClient.get('/audit', { params })),
};

// Shapes below match what SettingsPage/SyncPage/UsersPage already consume.
export interface SettingsMap { [key: string]: unknown }

export const userApi = {
  list: () => unwrap<{ items: unknown[] }>(apiClient.get('/users')),
  create: (body: unknown) => unwrap<unknown>(apiClient.post('/users', body)),
  update: (id: string, body: unknown) => unwrap<unknown>(apiClient.put(`/users/${id}`, body)),
  updateMe: (body: { fullName: string; idNumber: string; email: string }) =>
    unwrap<AuthUser>(apiClient.put('/users/me', body)),
  setActive: (id: string, active: boolean) =>
    unwrap<unknown>(apiClient.patch(`/users/${id}/active`, { active })),
  approve: (id: string) =>
    unwrap<unknown>(apiClient.patch(`/users/${id}/approve`)),
  // ADMIN-only offline recovery. The server refuses self-targets; use
  // authApi.changePassword for the signed-in admin's own account.
  resetPassword: (id: string, newPassword: string) =>
    unwrap<unknown>(apiClient.post(`/users/${id}/reset-password`, { newPassword })),
};

export const settingsApi = {
  get: () => unwrap<SettingsMap>(apiClient.get('/settings')),
  set: (key: string, value: unknown) => unwrap<unknown>(apiClient.put(`/settings/${key}`, { value })),
  update: (key: string, value: unknown) => unwrap<unknown>(apiClient.put(`/settings/${key}`, { value })),
};

export const syncApi = {
  status: () => unwrap<SyncStatus>(apiClient.get('/sync/status')),
  now: () => unwrap<SyncStatus>(apiClient.post('/sync/now')),
  retry: () => unwrap<SyncStatus>(apiClient.post('/sync/retry')),
  restore: () =>
    unwrap<{ restored: Record<string, number> }>(apiClient.post('/sync/restore')),
  configure: (body: { url?: string; token?: string; atlasUri?: string; enabled?: boolean }) =>
    unwrap<{ configured: boolean; enabled: boolean; intervalMs: number }>(
      apiClient.post('/sync/configure', body),
    ),
};

// Offline ZIP of the local MongoDB only. Neither call touches Atlas.
// Large backups can exceed the default 20s request budget, so both calls get
// a longer timeout; generation and restore are bounded by the server anyway.
const BACKUP_TIMEOUT_MS = 300_000;

export const backupApi = {
  download: async () => {
    const response = await apiClient.get('/backup/download', {
      responseType: 'blob',
      timeout: BACKUP_TIMEOUT_MS,
    });
    const disposition = String(response.headers['content-disposition'] || '');
    const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || 'labtrack-backup.zip';
    return { blob: new Blob([response.data], { type: 'application/zip' }), filename };
  },
  restore: (data: string) =>
    unwrap<{ restored: Record<string, number>; total: number }>(
      apiClient.post('/backup/restore', { data }, { timeout: BACKUP_TIMEOUT_MS }),
    ),
};
