import { useState, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { equipmentApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { Button } from '../../components/ui/controls';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';
import { Pagination } from '../../components/ui/Pagination';
import { Dialog, DialogContent } from '../../components/ui/dialog';
import { InventoryToolbar } from '../../components/inventory/InventoryToolbar';
import { EquipmentTable } from '../../components/inventory/EquipmentTable';
import { NewEquipmentModal } from '../../components/inventory/NewEquipmentModal';
import type { SortField, SortOrder, StatusFilter } from '../../components/inventory/types';

export function InventoryPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ACTIVE');
  const [showNew, setShowNew] = useState(false);
  const [archiving, setArchiving] = useState<string | null>(null);

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Sorting state
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

  const role = useAuthStore((s) => s.user?.role);
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['equipment', { search, category }],
    queryFn: () =>
      equipmentApi.list({
        ...(search ? { search } : {}),
        ...(category ? { category } : {}),
      }),
  });

  const archive = useMutation({
    mutationFn: (id: string) => equipmentApi.archive(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      setArchiving(null);
      push({ kind: 'success', title: 'Equipment archived. History is preserved.' });
    },
    onError: (e) => push({ kind: 'error', title: friendlyError(toError(e).code) }),
  });

  const rawData = list.data ?? [];

  // Extract distinct categories
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    rawData.forEach((item: any) => {
      if (item.category?.trim()) set.add(item.category.trim());
    });
    return Array.from(set).sort();
  }, [rawData]);

  // Filter rows
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawData.filter((e: any) => {
      if (q) {
        const matchesQuery =
          e.name?.toLowerCase().includes(q) ||
          e.code?.toLowerCase().includes(q) ||
          e.category?.toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }
      if (category && e.category?.toLowerCase() !== category.toLowerCase()) return false;
      if (statusFilter === 'ACTIVE' && !e.active) return false;
      if (statusFilter === 'ARCHIVED' && e.active) return false;
      return true;
    });
  }, [rawData, search, category, statusFilter]);

  // Sort rows
  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a: any, b: any) => {
      let cmp = 0;
      if (sortField === 'name') cmp = (a.name || '').localeCompare(b.name || '');
      else if (sortField === 'code') cmp = (a.code || '').localeCompare(b.code || '');
      else if (sortField === 'category') cmp = (a.category || '').localeCompare(b.category || '');
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortField, sortOrder]);

  // Paginated rows
  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, page, pageSize]);

  // Active filters count
  const activeFiltersCount =
    (category ? 1 : 0) + (search ? 1 : 0);

  const resetFilters = () => {
    setSearch('');
    setCategory('');
    setStatusFilter('ACTIVE');
    setPage(1);
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Top Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Inventory</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Laboratory apparatus and precision instruments.
          </p>
        </div>

        {role === 'ADMIN' && (
          <button
            type="button"
            onClick={() => setShowNew(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C6E] px-4 py-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#105967] active:bg-[#0c4b57] self-start sm:self-auto "
          >
            <Plus className="h-4 w-4" />
            <span>New equipment</span>
          </button>
        )}
      </div>

      {/* Main Unified Card Container */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
        <InventoryToolbar
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          category={category}
          onCategoryChange={(v) => {
            setCategory(v);
            setPage(1);
          }}
          categories={availableCategories}
          statusFilter={statusFilter}
          onStatusFilterChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          activeFiltersCount={activeFiltersCount}
          onReset={resetFilters}
        />

        {/* Table Content */}
        {list.isPending ? (
          <div className="p-4">
            <TableSkeleton cols={4} rows={6} />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <ErrorBanner
              message="Cannot load inventory from the local service."
              onRetry={() => list.refetch()}
            />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={
                activeFiltersCount > 0
                  ? 'No matching equipment found'
                  : statusFilter === 'ARCHIVED'
                  ? 'No archived equipment'
                  : 'No equipment registered'
              }
              body={
                activeFiltersCount > 0
                  ? 'Try adjusting your search query or category filter.'
                  : statusFilter === 'ARCHIVED'
                  ? 'There is currently no archived apparatus in the laboratory registry.'
                  : 'Add your first apparatus or inventory item to start tracking laboratory equipment.'
              }
              action={
                activeFiltersCount > 0 ? (
                  <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                    Clear all filters
                  </Button>
                ) : role === 'ADMIN' && statusFilter === 'ACTIVE' ? (
                  <Button onClick={() => setShowNew(true)} className="mt-2 text-xs">
                    Register new equipment
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <EquipmentTable
            rows={paginatedRows}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            role={role}
            onArchive={setArchiving}
          />
        )}

        {/* Common Pagination embedded at bottom of card */}
        <Pagination
          currentPage={page}
          totalItems={sortedRows.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[10, 25, 50]}
        />
      </div>

      {/* New Equipment Dialog Modal */}
      <Dialog open={showNew} onOpenChange={setShowNew}>
        <DialogContent className="max-w-lg">
          {showNew && (
            <NewEquipmentModal
              onClose={() => setShowNew(false)}
              onDone={() => {
                setShowNew(false);
                qc.invalidateQueries({ queryKey: ['equipment'] });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Archive Confirmation Dialog */}
      {archiving && (
        <ConfirmDialog
          title="Archive equipment?"
          danger
          confirmLabel="Archive"
          body="This equipment will no longer appear in active inventory or new borrowing transactions. Existing borrowing history is preserved."
          onCancel={() => setArchiving(null)}
          onConfirm={() => archive.mutate(archiving)}
          busy={archive.isPending}
        />
      )}
    </div>
  );
}
