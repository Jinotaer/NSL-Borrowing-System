import { useEffect, useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus } from 'lucide-react';
import { borrowingApi, inventoryApi, reportApi, qk } from '../../features/queries';
import { PageHeader } from '../../components/layout/shell';
import { TableSkeleton, ErrorBanner } from '../../components/ui/states';
import type { BorrowingTransaction } from '../../types';
import { DashboardMetricCards } from '../../components/dashboard/DashboardMetricCards';
import { BorrowingStatusCard } from '../../components/dashboard/BorrowingStatusCard';
import { BorrowingActivityCard } from '../../components/dashboard/BorrowingActivityCard';
import { RecentBorrowsCard } from '../../components/dashboard/RecentBorrowsCard';

export function DashboardPage() {
  const overview = useQuery({
    queryKey: qk.overview,
    queryFn: inventoryApi.overview,
    refetchInterval: 60000,
  });
  const summary = useQuery({
    queryKey: qk.reportSummary,
    queryFn: reportApi.summary,
  });
  const active = useQuery({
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

  // Table state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'OVERDUE' | 'RETURNED'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Last 7 days computation for the activity curve
  const past7Days = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      d.setHours(0, 0, 0, 0);
      return d;
    });
  }, []);

  const chartData = useMemo(() => {
    const borrowCounts = [0, 0, 0, 0, 0, 0, 0];
    const returnCounts = [0, 0, 0, 0, 0, 0, 0];

    const allActive = active.data ?? [];
    const allReturned = returnedTxns.data ?? [];

    past7Days.forEach((day, idx) => {
      const nextDay = new Date(day);
      nextDay.setDate(nextDay.getDate() + 1);

      borrowCounts[idx] =
        allActive.filter((t) => {
          const bd = new Date(t.borrowedAt);
          return bd >= day && bd < nextDay;
        }).length +
        allReturned.filter((t) => {
          const bd = new Date(t.borrowedAt);
          return bd >= day && bd < nextDay;
        }).length;

      returnCounts[idx] = allReturned.filter((t) => {
        if (!t.returnedAt) return false;
        const rd = new Date(t.returnedAt);
        return rd >= day && rd < nextDay;
      }).length;
    });

    const maxVal = Math.max(5, ...borrowCounts, ...returnCounts);
    return { borrowCounts, returnCounts, maxVal };
  }, [past7Days, active.data, returnedTxns.data]);

  const weeklyBorrowCount = chartData.borrowCounts.reduce((total, count) => total + count, 0);
  const weeklyReturnCount = chartData.returnCounts.reduce((total, count) => total + count, 0);

  // Combined transactions list for the table
  const allTransactions = useMemo(() => {
    const map = new Map<string, BorrowingTransaction>();
    (active.data ?? []).forEach((t) => map.set(t.transactionId, t));
    (overdueTxns.data ?? []).forEach((t) => map.set(t.transactionId, t));
    (returnedTxns.data ?? []).forEach((t) => map.set(t.transactionId, t));
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.borrowedAt).getTime() - new Date(a.borrowedAt).getTime()
    );
  }, [active.data, overdueTxns.data, returnedTxns.data]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTransactions.filter((t) => {
      const isOverdue = t.status === 'ACTIVE' && new Date(t.expectedReturnAt).getTime() < Date.now();

      if (statusFilter === 'OVERDUE' && !isOverdue) return false;
      if (statusFilter === 'ACTIVE' && (isOverdue || t.status !== 'ACTIVE')) return false;
      if (statusFilter === 'RETURNED' && t.status !== 'COMPLETED') return false;

      if (!q) return true;
      if (t.borrower.fullName?.toLowerCase().includes(q)) return true;
      if (t.borrower.studentId?.toLowerCase().includes(q)) return true;
      if (t.transactionId?.toLowerCase().includes(q)) return true;
      if (t.borrower.college?.toLowerCase().includes(q)) return true;
      if (t.batchId?.toLowerCase().includes(q)) return true;
      return t.item.code?.toLowerCase().includes(q) || t.item.name?.toLowerCase().includes(q);
    });
  }, [allTransactions, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  // Filtering can shrink the result set below the current page. Clamp the page
  // used for rendering so the table can never point at an empty slice.
  const currentPage = Math.min(page, totalPages);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);
  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTransactions.slice(start, start + pageSize);
  }, [filteredTransactions, currentPage, pageSize]);

  if (overview.isPending || summary.isPending) return <TableSkeleton rows={8} cols={4} />;
  if (overview.isError) {
    return (
      <ErrorBanner
        message="Cannot reach the local LabTrack service. Borrowing still works once it is running."
        onRetry={() => overview.refetch()}
      />
    );
  }


const overdueCount = summary.data?.overdueTransactions ?? overdueTxns.data?.length ?? 0;
const activeCount = (active.data ?? []).filter((t) => {
  return new Date(t.expectedReturnAt).getTime() >= Date.now();
}).length;
const returnedCount = returnedTxns.data?.length ?? 0;
const totalLoans = activeCount + overdueCount + returnedCount;

const changeSearch = (value: string) => {
  setSearch(value);
  setPage(1);
};
const changeStatusFilter = (value: 'ALL' | 'ACTIVE' | 'OVERDUE' | 'RETURNED') => {
  setStatusFilter(value);
  setPage(1);
};
const changePageSize = (size: number) => {
  setPageSize(size);
  setPage(1);
};

return (
  <div className="space-y-6">

    {/* Page Header */}
    <PageHeader
      title="Dashboard"
      subtitle="Laboratory operations and inventory at a glance"
      action={
        <Link to="/borrow" className="btn-primary inline-flex items-center gap-1.5">
          <Plus className="h-4 w-4" />
          <span>Borrow items</span>
        </Link>
      }
    />

    {/* 1. Top Row: 4 Minimal Metric Cards (Unified Minimal Palette) */}
    <DashboardMetricCards
      borrowedItems={overview.data?.borrowedItems ?? 0}
      activeLoans={active.data?.length ?? 0}
      overdueCount={overdueCount}
      totalEquipment={overview.data?.totalEquipment ?? 0}
      totalApparatus={overview.data?.totalApparatus ?? 0}
    />

    {/* Alert Banner if Overdue */}
    {overdueCount > 0 && (
      <div
        role="alert"
        className="flex items-center justify-between rounded-xl border border-red-200/80 bg-red-50/80 px-4 py-3 text-xs text-red-900"
      >
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
          <span>
            <strong>{overdueCount} overdue borrowing{overdueCount === 1 ? '' : 's'}</strong> require attention. Items are past their agreed return schedule.
          </span>
        </div>
        <Link to="/borrow" className="font-semibold text-red-700 hover:text-red-900 underline ml-2 shrink-0">
          Review overdue list &rarr;
        </Link>
      </div>
    )}

    {/* 2. Middle Row: Borrowing status Donut + Borrowing Activity Line Chart */}
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Borrowing Status Donut */}
      <BorrowingStatusCard
        totalLoans={totalLoans}
        activeCount={activeCount}
        overdueCount={overdueCount}
        returnedCount={returnedCount}
        borrowedItems={overview.data?.borrowedItems ?? 0}
      />

      {/* Right: Borrowing Activity / Activity Trend Curve */}
      <BorrowingActivityCard
        chartData={chartData}
        days={past7Days}
        weeklyBorrowCount={weeklyBorrowCount}
        weeklyReturnCount={weeklyReturnCount}
        borrowedItems={overview.data?.borrowedItems ?? 0}
        onRefresh={() => {
          active.refetch();
          returnedTxns.refetch();
          overview.refetch();
        }}
      />
    </div>

    {/* 3. Bottom Row: Recent borrows table */}
    <RecentBorrowsCard
      rows={paginatedTransactions}
      totalItems={filteredTransactions.length}
      search={search}
      onSearchChange={changeSearch}
      statusFilter={statusFilter}
      onStatusFilterChange={changeStatusFilter}
      currentPage={currentPage}
      pageSize={pageSize}
      onPageChange={setPage}
      onPageSizeChange={changePageSize}
    />
  </div>
);
}
