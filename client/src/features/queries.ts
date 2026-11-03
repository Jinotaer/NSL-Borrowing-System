import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  equipmentApi, apparatusApi, apparatusCategoriesApi, inventoryItemsApi, inventoryApi,
  borrowingApi, reportApi, auditApi, userApi, settingsApi, syncApi, semesterApi, chemicalApi,
  backupApi,
  type SemesterInput, type UpdateRegistryItemInput, type UpdateRegistryItemResult,
} from '../services/api/endpoints';
import type { Apparatus, ItemKind, RegistryUnit } from '../types';

// TanStack Query owns ALL server state. Keys are invalidated by mutations,
// refetched on window focus; never copied into Zustand.
export const qk = {
  // Combined lendable-items list (equipment + apparatus catalogs merged).
  items: ['inventory', 'items'] as const,
  chemicals: ['chemicals'] as const,
  chemicalUsages: ['chemicals', 'usages'] as const,
  equipment: ['equipment'] as const,
  equipmentDetail: (id: string) => ['equipment', id] as const,
  apparatus: ['apparatus'] as const,
  apparatusDetail: (id: string) => ['apparatus', id] as const,
  apparatusCategories: ['apparatus-categories'] as const,
  semesters: ['semesters'] as const,
  currentSemester: ['semesters', 'current'] as const,
  overview: ['inventory', 'overview'] as const,
  movements: (id: string, unitId?: string) => ['inventory', id, 'movements', unitId ?? 'all'] as const,
  txn: (id: string) => ['txn', id] as const,
  batch: (id: string) => ['batch', id] as const,
  activeTxns: ['txns', 'active'] as const,
  overdueTxns: ['txns', 'overdue'] as const,
  returnedTxns: ['txns', 'returned'] as const,
  reportSummary: ['reports', 'summary'] as const,
  mostBorrowed: ['reports', 'most-borrowed'] as const,
  monthlyReport: (params?: Record<string, any>) => ['reports', 'monthly-items', params] as const,
  audit: ['audit'] as const,
  users: ['users'] as const,
  settings: ['settings'] as const,
  sync: ['sync', 'status'] as const,
  // Public bootstrap probe read by SetupGate and updated after a successful setup.
  setupStatus: ['auth', 'setup-status'] as const,
};

/** Invalidate every view that can show an item's status or count. */
export function useInvalidateInventory() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: qk.items });
    qc.invalidateQueries({ queryKey: qk.equipment });
    qc.invalidateQueries({ queryKey: qk.apparatus });
    qc.invalidateQueries({ queryKey: qk.overview });
    qc.invalidateQueries({ queryKey: qk.reportSummary });
    qc.invalidateQueries({ queryKey: qk.mostBorrowed });
  };
}

export function useInventoryItems(params?: Record<string, string | number>, enabled = true) {
  return useQuery({
    queryKey: [...qk.items, params],
    queryFn: () => inventoryItemsApi.list(params),
    enabled,
  });
}

export function useChemicals(
  params?: Record<string, string | number>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...qk.chemicals, params],
    queryFn: () => chemicalApi.list(params),
    enabled,
  });
}

export function useChemicalUsages(
  params?: Record<string, string | number>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...qk.chemicalUsages, params],
    queryFn: () => chemicalApi.usages(params),
    enabled,
  });
}

export function useInventoryOverview() {
  return useQuery({ queryKey: qk.overview, queryFn: inventoryApi.overview, refetchInterval: 60000 });
}

/**
 * Adding physical items to a catalog. Takes the registry so both the equipment
 * and apparatus tables can share one hook, and returns the newly minted units so
 * the caller can offer exactly those labels for printing.
 */
export function useAddUnits() {
  const invalidate = useInvalidateInventory();
  return useMutation({
    mutationFn: ({ itemKind, itemId, ...body }: {
      itemKind: ItemKind;
      itemId: string;
      count: number;
      serials?: (string | undefined)[];
      condition?: string;
    }): Promise<RegistryUnit[] | Apparatus> =>
      itemKind === 'EQUIPMENT'
        ? equipmentApi.addUnits(itemId, body)
        : apparatusApi.addUnits(itemId, body),
    onSuccess: invalidate,
  });
}

/** Confirm the opening count of a newly registered apparatus group. */
export function useVerifyApparatusOpening() {
  const invalidate = useInvalidateInventory();
  return useMutation({
    mutationFn: ({ id, condition }: { id: string; condition?: string }) =>
      apparatusApi.verifyOpening(id, { condition }),
    onSuccess: invalidate,
  });
}

/**
 * Correct one physical item. `targetKind` is the selected Registry, so the same
 * mutation covers renames, serial/category edits and a move between registries.
 * A move returns freshly minted catalog/unit codes for the new label.
 */
export function useUpdateRegistryItem() {
  const qc = useQueryClient();
  const invalidate = useInvalidateInventory();
  return useMutation<
    UpdateRegistryItemResult,
    unknown,
    { itemKind: ItemKind; itemId: string; unitId: string } & UpdateRegistryItemInput
  >({
    mutationFn: ({ itemKind, itemId, unitId, ...body }) =>
      inventoryItemsApi.updateUnit(itemKind, itemId, unitId, body),
    onSuccess: () => {
      invalidate();
      // Choosing "Other" can create a category on the server; refresh the
      // vocabulary so the next dialog can name it.
      qc.invalidateQueries({ queryKey: qk.apparatusCategories });
    },
  });
}

/**
 * The apparatus category vocabulary. Cached for the session because it changes
 * rarely and the registration form needs it on every open.
 */
export function useApparatusCategories(includeInactive = false) {
  return useQuery({
    queryKey: [...qk.apparatusCategories, includeInactive ? 'all' : 'active'],
    queryFn: () => apparatusCategoriesApi.list(includeInactive),
    staleTime: 5 * 60 * 1000,
  });
}

/** Adding or retiring a category refreshes the picker everywhere. */
export function useApparatusCategoryMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: qk.apparatusCategories });
  return {
    create: useMutation({
      mutationFn: apparatusCategoriesApi.create,
      onSuccess: invalidate,
    }),
    deactivate: useMutation({
      mutationFn: apparatusCategoriesApi.deactivate,
      onSuccess: invalidate,
    }),
  };
}

export function useSemesters() {
  return useQuery({
    queryKey: qk.semesters,
    queryFn: semesterApi.list,
    staleTime: 60 * 1000,
  });
}

/**
 * The semester covering today. This is a separate key from the full list so the
 * borrow gate and the management page can invalidate independently.
 */
export function useCurrentSemester() {
  return useQuery({
    queryKey: qk.currentSemester,
    queryFn: semesterApi.current,
    staleTime: 60 * 1000,
  });
}

export function useSemesterMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: qk.semesters });
    qc.invalidateQueries({ queryKey: qk.currentSemester });
    qc.invalidateQueries({ queryKey: ['reports'] });
  };
  return {
    create: useMutation({
      mutationFn: (body: SemesterInput) => semesterApi.create(body),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ semesterId, ...body }: Partial<SemesterInput> & { semesterId: string }) =>
        semesterApi.update(semesterId, body),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (semesterId: string) => semesterApi.remove(semesterId),
      onSuccess: invalidate,
    }),
  };
}

export function useBorrowingMutations() {
  const qc = useQueryClient();
  const invalidate = useInvalidateInventory();
  // A borrow touches transaction lists, the batch receipt, and every inventory
  // view. Invalidating by prefix catches whichever batch pages are open.
  const invalidateBorrowingViews = () => {
    qc.invalidateQueries({ queryKey: ['txns'] });
    qc.invalidateQueries({ queryKey: ['batch'] });
    invalidate();
  };
  const create = useMutation({
    mutationFn: borrowingApi.create,
    onSuccess: invalidateBorrowingViews,
  });
  const returnItems = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) => borrowingApi.returnItems(id, body),
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: qk.txn(id) });
      invalidateBorrowingViews();
    },
  });
  return { create, returnItems };
}

export {
  equipmentApi, apparatusApi, apparatusCategoriesApi, inventoryItemsApi, inventoryApi,
  borrowingApi, reportApi, auditApi, userApi, settingsApi, syncApi, semesterApi, chemicalApi,
  backupApi,
};
