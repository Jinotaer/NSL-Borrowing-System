import { apiClient, unwrap } from './client';
import type {
  AuthUser, BorrowingTransaction, Equipment, EquipmentUnit, SyncStatus,
} from '../../types';

// One function per backend route (see server/src/routes). Pages use TanStack
// Query over these; mutations invalidate the matching query keys.
export const authApi = {
  login: (email: string, password: string) =>
    unwrap<{ token: string; user: AuthUser }>(apiClient.post('/auth/login', { email, password })),
  me: () => unwrap<{ user: AuthUser }>(apiClient.get('/auth/me')),
  logout: () => unwrap(apiClient.post('/auth/logout')),
  forgotPassword: (email: string) =>
    unwrap<{ message: string }>(apiClient.post('/auth/forgot-password', { email })),
  verifyResetCode: (email: string, code: string) =>
    unwrap<{ valid: boolean }>(apiClient.post('/auth/verify-reset-code', { email, code })),
  resetPassword: (email: string, code: string, password: string) =>
    unwrap<{ message: string }>(apiClient.post('/auth/reset-password', { email, code, password })),
};

export const equipmentApi = {
  list: (params?: Record<string, string>) =>
    unwrap<Equipment[]>(apiClient.get('/equipment', { params })),
  create: (body: unknown) => unwrap<Equipment>(apiClient.post('/equipment', body)),
  archive: (id: string) => unwrap<Equipment>(apiClient.patch(`/equipment/${id}/archive`)),
  units: (equipmentId: string) =>
    unwrap<EquipmentUnit[]>(apiClient.get(`/equipment/${equipmentId}/units`)),
  addUnit: (equipmentId: string, body: unknown) =>
    unwrap<EquipmentUnit>(apiClient.post(`/equipment/${equipmentId}/units`, body)),
  lookupQr: (qrCode: string) =>
    unwrap<{ unit: EquipmentUnit; equipment: Equipment | null; borrowable: boolean; retired: boolean }>(
      apiClient.get(`/equipment/units/qr/${encodeURIComponent(qrCode)}`),
    ),
  qrLabelUrl: (qrCode: string) => `/api/qr/${encodeURIComponent(qrCode)}/label`,
};

export const borrowingApi = {
  create: (body: unknown) =>
    unwrap<BorrowingTransaction>(apiClient.post('/borrowings', body)),
  get: (transactionId: string) =>
    unwrap<BorrowingTransaction>(apiClient.get(`/borrowings/${transactionId}`)),
  active: () => unwrap<BorrowingTransaction[]>(apiClient.get('/borrowings/active')),
  overdue: () => unwrap<BorrowingTransaction[]>(apiClient.get('/borrowings/overdue')),
  returnItems: (transactionId: string, body: unknown) =>
    unwrap<unknown>(apiClient.post(`/borrowings/${transactionId}/returns`, body)),
};

export const inventoryApi = {
  overview: () => unwrap<{ totalEquipmentTypes: number; borrowedUnits: number; activeTransactions: number }>(apiClient.get('/inventory/overview')),
  movements: (equipmentId: string) => unwrap<unknown[]>(apiClient.get(`/inventory/${equipmentId}/movements`)),
};

export const reportApi = {
  summary: () => unwrap<{ totalTypes: number; activeTransactions: number; overdueTransactions: number }>(apiClient.get('/reports/summary')),
  mostBorrowed: () => unwrap<{ _id: string; timesBorrowed: number; totalQty: number }[]>(apiClient.get('/reports/most-borrowed')),
  overdue: () => unwrap<BorrowingTransaction[]>(apiClient.get('/reports/overdue')),
  // Excel is generated server-side from stored records; renderer just downloads the blob.
  downloadHistory: async () => {
    const res = await apiClient.get('/reports/borrowing-history', { responseType: 'blob' });
    return res.data as Blob;
  },
};

export const auditApi = {
  list: (params?: Record<string, string>) => unwrap<unknown[]>(apiClient.get('/audit', { params })),
};

export const userApi = {
  list: () => unwrap<{ items: AuthUser[]; total: number }>(apiClient.get('/users')),
  create: (body: unknown) => unwrap<AuthUser>(apiClient.post('/users', body)),
  update: (id: string, body: unknown) => unwrap<AuthUser>(apiClient.put(`/users/${id}`, body)),
  setActive: (id: string, active: boolean) => unwrap<AuthUser>(apiClient.patch(`/users/${id}/active`, { active })),
};

export const settingsApi = {
  get: () => unwrap<Record<string, unknown>>(apiClient.get('/settings')),
  update: (key: string, value: unknown) => unwrap<unknown>(apiClient.put(`/settings/${key}`, { value })),
};

export const syncApi = {
  status: () => unwrap<SyncStatus>(apiClient.get('/sync/status')),
  retry: () => unwrap<{ requeued: number }>(apiClient.post('/sync/retry')),
};

export const backupApi = {
  list: () => unwrap<{ name: string; path: string }[]>(apiClient.get('/backups')),
  run: () => unwrap<{ dir: string }>(apiClient.post('/backups')),
};
