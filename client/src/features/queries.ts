import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { equipmentApi, inventoryApi, borrowingApi, reportApi, auditApi, userApi, settingsApi, syncApi, backupApi } from '../services/api/endpoints';

// TanStack Query owns ALL server state. Keys are invalidated by mutations,
// refetched on window focus + dashboard return; never copied into Zustand.
export const qk = {
  equipment: ['equipment'] as const,
  units: (id: string) => ['equipment', id, 'units'] as const,
  overview: ['inventory', 'overview'] as const,
  movements: (id: string) => ['inventory', id, 'movements'] as const,
  txn: (id: string) => ['txn', id] as const,
  activeTxns: ['txns', 'active'] as const,
  overdueTxns: ['txns', 'overdue'] as const,
  reportSummary: ['reports', 'summary'] as const,
  mostBorrowed: ['reports', 'most-borrowed'] as const,
  audit: ['audit'] as const,
  users: ['users'] as const,
  settings: ['settings'] as const,
  sync: ['sync', 'status'] as const,
};

export function useEquipmentList(params?: Record<string, string>) {
  return useQuery({ queryKey: [...qk.equipment, params], queryFn: () => equipmentApi.list(params) });
}
export function useInventoryOverview() {
  return useQuery({ queryKey: qk.overview, queryFn: inventoryApi.overview, refetchInterval: 60000 });
}
export function useBorrowingMutations() {
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: borrowingApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.activeTxns }); qc.invalidateQueries({ queryKey: qk.overview }); },
  });
  const returnItems = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) => borrowingApi.returnItems(id, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.activeTxns }); qc.invalidateQueries({ queryKey: qk.overdueTxns }); qc.invalidateQueries({ queryKey: qk.overview }); },
  });
  return { create, returnItems };
}

export { equipmentApi, inventoryApi, borrowingApi, reportApi, auditApi, userApi, settingsApi, syncApi, backupApi };
