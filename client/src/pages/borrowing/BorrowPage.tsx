import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, AlertTriangle } from 'lucide-react';
import { borrowingApi, qk, useCurrentSemester } from '../../features/queries';
import type { BorrowingTransaction } from '../../types';
import { semesterRangeLabel } from '../../lib/semester';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { BorrowingsTable } from '../../components/borrowing/BorrowingsTable';
import { BorrowingsToolbar } from '../../components/borrowing/BorrowingsToolbar';
import { BorrowWizard } from '../../components/borrowing/BorrowWizard';
import {
  PAGE_SIZES,
  type BorrowScope, type BorrowSortField, type BorrowSortOrder,
} from '../../components/borrowing/types';

export function BorrowPage() {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<BorrowScope>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<BorrowSortField>('due');
  const [sortOrder, setSortOrder] = useState<BorrowSortOrder>('asc');
  const nav = useNavigate();
  const currentSemester = useCurrentSemester();
  const activeSemester = currentSemester.data ?? null;
  const semesterReady = currentSemester.isSuccess && Boolean(activeSemester);

  const activeTxns = useQuery({
    queryKey: qk.activeTxns,
    queryFn: borrowingApi.active,
  });
  const overdueTxns = useQuery({
    queryKey: qk.overdueTxns,
    queryFn: borrowingApi.overdue,
  });
  const returnedTxns = useQuery({
    queryKey: qk.returnedTxns,
    queryFn: borrowingApi.returned,
  });

  // Scope drives which list is shown: all, active borrowings, overdue, or returned.
  const raw: BorrowingTransaction[] = useMemo(() => {
    if (scope === 'ALL') {
      const all = [
        ...(activeTxns.data ?? []),
        ...(overdueTxns.data ?? []),
        ...(returnedTxns.data ?? []),
      ];
      // Deduplicate: overdue items also appear in the active list.
      const seen = new Set<string>();
      return all.filter((t) => {
        if (seen.has(t.transactionId)) return false;
        seen.add(t.transactionId);
        return true;
      });
    }
    if (scope === 'OVERDUE') return overdueTxns.data ?? [];
    if (scope === 'RETURNED') return returnedTxns.data ?? [];
    return activeTxns.data ?? [];
  }, [scope, activeTxns.data, overdueTxns.data, returnedTxns.data]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((t) => {
      if (t.borrower.fullName?.toLowerCase().includes(q)) return true;
      if (t.borrower.studentId?.toLowerCase().includes(q)) return true;
      if (t.transactionId?.toLowerCase().includes(q)) return true;
      if (t.borrower.college?.toLowerCase().includes(q)) return true;
      if (t.borrower.course?.toLowerCase().includes(q)) return true;
      if (t.borrower.department?.toLowerCase().includes(q)) return true;
      if (t.batchId?.toLowerCase().includes(q)) return true;
      return (
        t.item.code?.toLowerCase().includes(q) || t.item.name?.toLowerCase().includes(q)
      );
    });
  }, [raw, search]);

  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'borrower') cmp = a.borrower.fullName.localeCompare(b.borrower.fullName);
      else if (sortField === 'idNumber') cmp = a.borrower.studentId.localeCompare(b.borrower.studentId);
      else if (sortField === 'college') cmp = (a.borrower.college || '').localeCompare(b.borrower.college || '');
      else if (sortField === 'transaction') cmp = a.transactionId.localeCompare(b.transactionId);
      else if (sortField === 'due') cmp = new Date(a.expectedReturnAt).getTime() - new Date(b.expectedReturnAt).getTime();
      else if (sortField === 'item') cmp = a.item.code.localeCompare(b.item.code);
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortField, sortOrder]);

  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, page, pageSize]);

  const filtered = search.trim().length > 0;
  const isPending = activeTxns.isPending || overdueTxns.isPending || returnedTxns.isPending;
  const isError = activeTxns.isError || overdueTxns.isError || returnedTxns.isError;

  const handleSort = (field: BorrowSortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // A fresh column always starts ascending, which for the return date means
      // the soonest deadline floats to the top.
      setSortOrder('asc');
    }
    setPage(1);
  };

  const changeScope = (next: BorrowScope) => {
    setScope(next);
    setPage(1);
  };

  const resetFilters = () => {
    setSearch('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Borrow"
        subtitle={
          activeSemester
            ? `${activeSemester.label} · ${semesterRangeLabel(activeSemester)}`
            : 'Items currently signed out, and the ones past their return date.'
        }
        action={
          <Button
            onClick={() => setWizardOpen(true)}
            disabled={!semesterReady}
            className="inline-flex items-center gap-1.5"
            title={
              semesterReady
                ? 'Start a borrowing'
                : 'Create a semester that covers today before borrowing'
            }
          >
            <Plus className="h-4 w-4" />
            <span>Borrow items</span>
          </Button>
        }
      />

      {currentSemester.isSuccess && !activeSemester && (
        <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">Borrowing is blocked until a semester covers today.</p>
              <p className="mt-0.5 text-amber-900/80">
                Create the current term with its university-defined dates.
              </p>
            </div>
          </div>
          <Link
            to="/semesters"
            className="self-start rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 sm:self-auto"
          >
            Create semester
          </Link>
        </div>
      )}

      {currentSemester.isError && (
        <ErrorBanner
          message="Could not check the active semester. Borrowing is disabled until the local service responds."
          onRetry={() => currentSemester.refetch()}
        />
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-none">
        <BorrowingsToolbar
          search={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          scope={scope}
          onScopeChange={changeScope}
          overdueCount={overdueTxns.data?.length ?? 0}
          filtered={filtered}
          onReset={resetFilters}
        />

        {isPending ? (
          <div className="p-4">
            <TableSkeleton cols={8} rows={6} />
          </div>
        ) : isError ? (
          <div className="p-4">
            <ErrorBanner
              message="Cannot load borrowing transactions from the local service."
              onRetry={() => { activeTxns.refetch(); overdueTxns.refetch(); returnedTxns.refetch(); }}
            />
          </div>
        ) : sortedRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={
                filtered ? 'No matching borrowings'
                  : scope === 'OVERDUE' ? 'Nothing is overdue'
                  : scope === 'RETURNED' ? 'No returned items yet'
                  : 'Nothing is signed out'
              }
              body={
                filtered
                  ? 'Try a different borrower name, ID number, item code, or transaction.'
                  : scope === 'OVERDUE'
                  ? 'Every item that is out is still inside its return window.'
                  : scope === 'RETURNED'
                  ? 'When borrowed items are returned and settled, they appear here.'
                  : 'Everything registered is on its shelf. Start a borrowing when an item leaves the lab.'
              }
              action={
                filtered ? (
                  <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                    Clear search
                  </Button>
                ) : scope === 'ACTIVE' ? (
                  <Button
                    onClick={() => setWizardOpen(true)}
                    disabled={!semesterReady}
                    className="mt-2 text-xs"
                  >
                    Borrow items
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <BorrowingsTable
            rows={paginatedRows}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onOpen={(id) => nav(`/borrow/${id}`)}
          />
        )}

        <Pagination
          currentPage={page}
          totalItems={sortedRows.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
          pageSizeOptions={PAGE_SIZES}
        />
      </div>

      {wizardOpen && activeSemester && (
        <BorrowWizard semester={activeSemester} onClose={() => setWizardOpen(false)} />
      )}
    </div>
  );
}
