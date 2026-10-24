import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';
import { SemesterFormDialog } from '../../components/semesters/SemesterFormDialog';
import { SemestersTable } from '../../components/semesters/SemestersTable';
import { SemestersToolbar } from '../../components/semesters/SemestersToolbar';
import {
  SEMESTER_PAGE_SIZES,
  type SemesterScope,
  type SemesterSortField,
  type SemesterSortOrder,
} from '../../components/semesters/types';
import { useCurrentSemester, useSemesterMutations, useSemesters } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { SEMESTER_TERM_LABELS, semesterRangeLabel } from '../../lib/semester';
import type { Semester } from '../../types';

export function SemestersPage() {
  const me = useAuthStore((s) => s.user);
  const push = useUiStore((s) => s.push);
  const list = useSemesters();
  const current = useCurrentSemester();
  const { remove } = useSemesterMutations();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Semester | null>(null);
  const [deleting, setDeleting] = useState<Semester | null>(null);

  // List controls, mirroring the borrowing list: client-side search, status
  // scope, sorting and pagination over the full semester calendar.
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<SemesterScope>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<SemesterSortField>('start');
  const [sortOrder, setSortOrder] = useState<SemesterSortOrder>('desc');

  const isAdmin = me?.role === 'ADMIN';
  const semesters = useMemo(() => list.data ?? [], [list.data]);
  const active = current.data ?? null;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return semesters.filter((semester) => {
      if (scope !== 'ALL' && semester.status !== scope) return false;
      if (!q) return true;
      return (
        semester.label.toLowerCase().includes(q) ||
        semester.academicYear.toLowerCase().includes(q) ||
        semester.semesterId.toLowerCase().includes(q) ||
        SEMESTER_TERM_LABELS[semester.term].toLowerCase().includes(q)
      );
    });
  }, [semesters, search, scope]);

  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'semester') cmp = a.label.localeCompare(b.label);
      else if (sortField === 'academicYear') cmp = a.academicYear.localeCompare(b.academicYear);
      else if (sortField === 'start') cmp = new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
      else if (sortField === 'end') cmp = new Date(a.endDate).getTime() - new Date(b.endDate).getTime();
      else cmp = a.status.localeCompare(b.status);
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortField, sortOrder]);

  // Deleting the last row of a page must not strand the reader on an empty
  // slice, so the page is clamped to the current result set before slicing.
  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, currentPage, pageSize]);

  const activeFilters = scope !== 'ALL' || search.trim().length > 0;

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (semester: Semester) => {
    setEditing(semester);
    setFormOpen(true);
  };

  const canEdit = (semester: Semester) => isAdmin || semester.status === 'UPCOMING';

  const handleSort = (field: SemesterSortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const resetFilters = () => {
    setSearch('');
    setScope('ALL');
    setPage(1);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.semesterId);
      push({ kind: 'success', title: 'Semester deleted.' });
      setDeleting(null);
    } catch (e) {
      const normalized = toError(e);
      push({ kind: 'error', title: friendlyError(normalized.code, normalized.message) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Semesters"
        subtitle="University-defined term dates. Borrowing is blocked until a semester covers today."
        action={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden />
            <span>New semester</span>
          </Button>
        }
      />

      {current.isPending ? null : current.isError ? (
        <ErrorBanner
          message="Could not check the active semester. Borrowing may be blocked."
          onRetry={() => current.refetch()}
        />
      ) : active ? (
        <div className="flex items-start gap-3 rounded-card border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Borrowing is open for {active.label}</p>
            <p className="mt-0.5 text-emerald-800/80">{semesterRangeLabel(active)}</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">Borrowing is blocked until a semester covers today.</p>
              <p className="mt-0.5 text-amber-900/80">
                {isAdmin || semesters.length === 0
                  ? 'Create the current term with its real start and end dates.'
                  : 'Ask an administrator to add the current term, or create an upcoming one.'}
              </p>
            </div>
          </div>
          {(isAdmin || semesters.length === 0) && (
            <Button onClick={openCreate} className="self-start sm:self-auto">
              <Plus className="h-4 w-4" aria-hidden />
              <span>Create semester</span>
            </Button>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
        <SemestersToolbar
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          scope={scope}
          onScopeChange={(v) => {
            setScope(v);
            setPage(1);
          }}
          filtered={activeFilters}
          onReset={resetFilters}
        />

        {list.isPending ? (
          <div className="p-4">
            <TableSkeleton rows={6} cols={6} />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <ErrorBanner message="Could not load semesters." onRetry={() => list.refetch()} />
          </div>
        ) : semesters.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No semesters yet"
              body="Add the university's current term before staff record any borrowing."
              action={
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" aria-hidden />
                  <span>Create the first semester</span>
                </Button>
              }
            />
          </div>
        ) : sortedRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No matching semesters"
              body="Try a different term, academic year, or status filter."
              action={
                <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                  Clear filters
                </Button>
              }
            />
          </div>
        ) : (
          <SemestersTable
            rows={pageRows}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            canEdit={canEdit}
            isAdmin={isAdmin}
            onEdit={openEdit}
            onDelete={setDeleting}
          />
        )}

        {sortedRows.length > 0 && (
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            {isAdmin
              ? 'Administrators can edit any semester and delete one with no borrowing records.'
              : 'Staff can edit an upcoming semester with no borrowing records. An administrator can correct a term after it starts.'}
          </div>
        )}

        <Pagination
          currentPage={currentPage}
          totalItems={sortedRows.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          pageSizeOptions={SEMESTER_PAGE_SIZES}
        />
      </div>

      {formOpen && (
        <SemesterFormDialog
          semester={editing}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onDone={() => {
            setFormOpen(false);
            setEditing(null);
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete semester"
          body={`Delete ${deleting.label}? This is refused if any borrowing record falls inside its dates.`}
          confirmLabel="Delete semester"
          danger
          busy={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
}
