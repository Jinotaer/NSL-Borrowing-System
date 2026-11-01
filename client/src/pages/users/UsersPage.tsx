import { useState, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { userApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { Button } from '../../components/ui/controls';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';
import { Pagination } from '../../components/ui/Pagination';
import { UsersToolbar } from '../../components/users/UsersToolbar';
import { UsersTable } from '../../components/users/UsersTable';
import { NewStaffDialog } from '../../components/users/NewStaffDialog';
import { EditStaffDialog } from '../../components/users/EditStaffDialog';
import { ResetPasswordDialog } from '../../components/users/ResetPasswordDialog';
import type { SortField, SortOrder, StatusFilter, RoleFilter } from '../../components/users/types';

export function UsersPage() {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ACTIVE');
  const [showNew, setShowNew] = useState(false);
  const [toggling, setToggling] = useState<{ id: string; active: boolean } | null>(null);
  const [approving, setApproving] = useState<any | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [resetting, setResetting] = useState<any | null>(null);

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Sorting state
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

  const me = useAuthStore((s) => s.user);
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['users'],
    queryFn: () => userApi.list().then((r) => r.items),
  });

  const toggle = useMutation({
    mutationFn: () => userApi.setActive(toggling!.id, toggling!.active),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      setToggling(null);
      push({ kind: 'success', title: 'Account updated.' });
    },
    onError: (e) => push({ kind: 'error', title: friendlyError(toError(e).code) }),
  });
  const approve = useMutation({
    mutationFn: () => userApi.approve(approving.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      setApproving(null);
      push({ kind: 'success', title: 'Account approved.' });
    },
    onError: (e) => push({ kind: 'error', title: friendlyError(toError(e).code) }),
  });

  const rawData: any[] = list.data ?? [];

  // Filter rows
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawData.filter((u: any) => {
      if (q) {
        const matchesQuery =
          u.fullName?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.idNumber?.toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }
      if (roleFilter && u.role !== roleFilter) return false;
      if (statusFilter === 'ACTIVE' && (!u.active || u.approvalPending)) return false;
      if (statusFilter === 'PENDING' && !u.approvalPending) return false;
      if (statusFilter === 'DISABLED' && (u.active || u.approvalPending)) return false;
      return true;
    });
  }, [rawData, search, roleFilter, statusFilter]);

  // Sort rows
  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a: any, b: any) => {
      let cmp = 0;
      if (sortField === 'name') cmp = (a.fullName || '').localeCompare(b.fullName || '');
      else if (sortField === 'email') cmp = (a.email || '').localeCompare(b.email || '');
      else if (sortField === 'role') cmp = (a.role || '').localeCompare(b.role || '');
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
    (roleFilter ? 1 : 0) + (search ? 1 : 0);

  const resetFilters = () => {
    setSearch('');
    setRoleFilter('');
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
          <h1 className="text-xl font-bold text-slate-900">Users</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Admin-managed staff accounts.
          </p>
        </div>

        <Button
          onClick={() => setShowNew(true)}
          className="self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span>Create staff</span>
        </Button>
      </div>

      {/* Main Unified Card Container */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <UsersToolbar
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          roleFilter={roleFilter}
          onRoleFilterChange={(v) => {
            setRoleFilter(v);
            setPage(1);
          }}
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
            <TableSkeleton cols={6} rows={6} />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <ErrorBanner
              message="Cannot load users."
              onRetry={() => list.refetch()}
            />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={
                activeFiltersCount > 0
                  ? 'No matching users found'
                  : statusFilter === 'DISABLED'
                  ? 'No disabled accounts'
                  : statusFilter === 'PENDING'
                  ? 'No pending accounts'
                  : 'No users'
              }
              body={
                activeFiltersCount > 0
                  ? 'Try adjusting your search query or role filter.'
                  : statusFilter === 'DISABLED'
                  ? 'There are currently no disabled staff accounts.'
                  : statusFilter === 'PENDING'
                  ? 'There are currently no accounts waiting for approval.'
                  : 'Create the first staff account to start tracking laboratory access.'
              }
              action={
                activeFiltersCount > 0 ? (
                  <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                    Clear all filters
                  </Button>
                ) : statusFilter === 'ACTIVE' ? (
                  <Button onClick={() => setShowNew(true)} className="mt-2 text-xs">
                    Create staff account
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <UsersTable
            rows={paginatedRows}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            currentUserId={me?.id}
            onToggle={(id, active) => setToggling({ id, active })}
            onApprove={setApproving}
            onEdit={setEditing}
            onResetPassword={setResetting}
          />
        )}

        {/* Common Pagination embedded at bottom of card */}
        <Pagination
          currentPage={page}
          totalItems={sortedRows.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[10, 25, 50, 100]}
        />
      </div>

      {/* Create a staff account */}
      {showNew && (
        <NewStaffDialog
          onClose={() => setShowNew(false)}
          onDone={() => {
            setShowNew(false);
            qc.invalidateQueries({ queryKey: ['users'] });
          }}
        />
      )}

      {/* Edit a staff account */}
      {editing && (
        <EditStaffDialog
          user={editing}
          readOnlyRole={editing.id === me?.id}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            qc.invalidateQueries({ queryKey: ['users'] });
          }}
        />
      )}

      {/* Reset a staff member's password (offline recovery) */}
      {resetting && (
        <ResetPasswordDialog
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => setResetting(null)}
        />
      )}

      {/* Enable / Disable Confirmation Dialog */}
      {toggling && (
        <ConfirmDialog
          title={toggling.active ? 'Enable this account?' : 'Disable this account?'}
          danger={!toggling.active}
          confirmLabel={toggling.active ? 'Enable' : 'Disable'}
          body={toggling.active ? 'The user will be able to log in again.' : 'The user will no longer be able to log in.'}
          onCancel={() => setToggling(null)}
          onConfirm={() => toggle.mutate()}
          busy={toggle.isPending}
        />
      )}
      {approving && (
        <ConfirmDialog
          title="Approve this account?"
          confirmLabel="Approve"
          body={`${approving.fullName} will be allowed to sign in as Staff.`}
          onCancel={() => setApproving(null)}
          onConfirm={() => approve.mutate()}
          busy={approve.isPending}
        />
      )}
    </div>
  );
}