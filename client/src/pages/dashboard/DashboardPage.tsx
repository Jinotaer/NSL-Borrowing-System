import { useEffect, useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Clock,
  AlertTriangle,
  Microscope,
  FlaskConical,
  Search,
  Calendar,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Plus,
} from 'lucide-react';
import { borrowingApi, inventoryApi, reportApi, qk } from '../../features/queries';
import { PageHeader } from '../../components/layout/shell';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';
import type { BorrowingTransaction } from '../../types';

// Helper to calculate smooth bezier curves for SVG
function pointsToSmoothPath(points: { x: number; y: number }[]) {
  if (points.length === 0) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i < points.length - 2 ? points[i + 2] : p2;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function DashboardStatusPill({ status, expectedReturnAt }: { status: string; expectedReturnAt: string }) {
  const isOverdue = status === 'ACTIVE' && new Date(expectedReturnAt).getTime() < Date.now();

  if (isOverdue) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200/80 bg-red-50/80 px-2.5 py-1 text-[11px] font-semibold text-red-700">
        <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
        <span>Overdue</span>
      </span>
    );
  }
  if (status === 'COMPLETED' || status === 'RETURNED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/80 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
        <span className="h-1.5 w-1.5 rounded-full bg-blue-500" aria-hidden="true" />
        <span>Returned</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-50/80 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
      <span>Borrowed</span>
    </span>
  );
}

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
  const pageSize = 5;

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

  // Donut geometry
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const borrowedRatio = totalLoans > 0 ? activeCount / totalLoans : 0;
  const overdueRatio = totalLoans > 0 ? overdueCount / totalLoans : 0;
  const returnedRatio = totalLoans > 0 ? returnedCount / totalLoans : 0;

  const borrowedDash = borrowedRatio * circumference;
  const overdueDash = overdueRatio * circumference;
  const returnedDash = returnedRatio * circumference;

  // Line chart SVG coordinates
  const svgWidth = 540;
  const svgHeight = 160;
  const padX = 35;
  const padY = 25;
  const chartW = svgWidth - 2 * padX;
  const chartH = svgHeight - 2 * padY;

  const borrowPoints = chartData.borrowCounts.map((val, i) => ({
    x: padX + (i / 6) * chartW,
    y: padY + chartH - (val / chartData.maxVal) * chartH,
  }));
  const returnPoints = chartData.returnCounts.map((val, i) => ({
    x: padX + (i / 6) * chartW,
    y: padY + chartH - (val / chartData.maxVal) * chartH,
  }));

  const borrowCurve = pointsToSmoothPath(borrowPoints);
  const returnCurve = pointsToSmoothPath(returnPoints);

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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Active Borrowings */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <span className="text-xs font-semibold text-slate-700">Borrowed Items</span>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-50 text-slate-700">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                {overview.data?.borrowedItems ?? 0}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Active: {active.data?.length ?? 0}
              </p>
            </div>
          </div>
        </div>

        {/* Card 2: Overdue items */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              {overdueCount > 0 && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
              <span className={`text-xs font-semibold ${overdueCount > 0 ? 'text-red-700' : 'text-slate-700'}`}>
                Overdue returns
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border ${
              overdueCount > 0 ? 'border-red-200 bg-red-50/50 text-red-600' : 'border-slate-200/80 bg-slate-50 text-slate-700'
            }`}>
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-2xl font-bold tracking-tight tnum ${overdueCount > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {overdueCount}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                {overdueCount === 0 ? 'All loans on schedule' : 'Requires follow-up'}
              </p>
            </div>
          </div>
        </div>

        {/* Card 3: Equipment Inventory */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <span className="text-xs font-semibold text-slate-700">Equipment inventory</span>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-50 text-slate-700">
              <Microscope className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                {overview.data?.totalEquipment ?? 0}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Serialized instruments
              </p>
            </div>
          </div>
        </div>

        {/* Card 4: Apparatus Inventory */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <span className="text-xs font-semibold text-slate-700">Apparatus inventory</span>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-50 text-slate-700">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                {overview.data?.totalApparatus ?? 0}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Containers &amp; lab tools
              </p>
            </div>
          </div>
        </div>
      </div>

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
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Borrowing status</h2>
              <span className="text-xs font-semibold text-slate-400">Status</span>
            </div>

            {/* Donut Chart and Legend */}
            <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-6">
              <div className="relative flex items-center justify-center">
                <svg className="h-40 w-40 -rotate-90" viewBox="0 0 160 160">
                  {/* Background Track */}
                  <circle
                    cx="80"
                    cy="80"
                    r={radius}
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth="18"
                  />
                  {totalLoans === 0 ? (
                    <circle
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="18"
                    />
                  ) : (
                    <>
                      {/* Borrowed (Amber) */}
                      {borrowedDash > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          fill="none"
                          stroke="#d97706"
                          strokeWidth="18"
                          strokeDasharray={`${borrowedDash} ${circumference}`}
                          strokeDashoffset="0"
                        />
                      )}
                      {/* Overdue (Red) */}
                      {overdueDash > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          fill="none"
                          stroke="#dc2626"
                          strokeWidth="18"
                          strokeDasharray={`${overdueDash} ${circumference}`}
                          strokeDashoffset={`${-borrowedDash}`}
                        />
                      )}
                      {/* Returned (Blue) */}
                      {returnedDash > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          fill="none"
                          stroke="#2563eb"
                          strokeWidth="18"
                          strokeDasharray={`${returnedDash} ${circumference}`}
                          strokeDashoffset={`${-(borrowedDash + overdueDash)}`}
                        />
                      )}
                    </>
                  )}
                </svg>

                {/* Center text inside Donut */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                    {totalLoans}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    Loans
                  </span>
                </div>
              </div>

              {/* Legend with minimal dots */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                    <span className="font-medium text-slate-600">Borrowed</span>
                  </div>
                  <span className="font-semibold text-slate-900 tnum">{activeCount}</span>
                </div>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                    <span className="font-medium text-slate-600">Overdue</span>
                  </div>
                  <span className="font-semibold text-slate-900 tnum">{overdueCount}</span>
                </div>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-500" />
                    <span className="font-medium text-slate-600">Returned</span>
                  </div>
                  <span className="font-semibold text-slate-900 tnum">{returnedCount}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Metric in Left Card */}
          <div className="mt-6 border-t border-slate-100 pt-4 text-center">
            <p className="text-2xl font-bold text-slate-900 tnum">
              {overview.data?.borrowedItems ?? 0}
            </p>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Total Units Out On Loan
            </p>
          </div>
        </div>

        {/* Right: Borrowing Activity / Activity Trend Curve */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 lg:col-span-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Borrowing activity</h2>
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-none">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span>This Week</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    active.refetch();
                    returnedTxns.refetch();
                    overview.refetch();
                  }}
                  title="Refresh activity"
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Sub-card with Borrowed vs Returned KPIs */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-8 rounded-xl border border-slate-200/80 bg-slate-50/60 px-5 py-3">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F5C6E]" aria-hidden="true" />
                    Borrowed
                  </p>
                  <p className="text-xl font-bold text-slate-900 tnum">{weeklyBorrowCount}</p>
                </div>
                <div className="h-8 w-px bg-slate-200" />
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-300" aria-hidden="true" />
                    Returned
                  </p>
                  <p className="text-xl font-bold text-slate-900 tnum">{weeklyReturnCount}</p>
                </div>
              </div>

              <div className="text-right">
                <p className="text-xs font-medium text-slate-500">Active now</p>
                <p className="text-xs font-semibold text-slate-700">
                  <span className="font-bold text-[#0F5C6E]">{active.data?.length ?? 0}</span> items on loan
                </p>
              </div>
            </div>

            {/* Minimal SVG Line / Curve Chart (No heavy gradients, clean strokes) */}
            <div className="mt-4 w-full overflow-hidden">
              <svg className="w-full h-44" viewBox={`0 0 ${svgWidth} ${svgHeight}`} preserveAspectRatio="none">
                {/* Horizontal reference grid lines */}
                {[0, 0.33, 0.66, 1].map((ratio) => {
                  const y = padY + chartH * ratio;
                  const labelVal = Math.round(chartData.maxVal * (1 - ratio));
                  return (
                    <g key={ratio}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={svgWidth - padX}
                        y2={y}
                        stroke="#f1f5f9"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={padX - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="text-[10px] fill-slate-400 font-sans"
                      >
                        {labelVal}
                      </text>
                    </g>
                  );
                })}

                {/* Return Curve (Muted Slate) */}
                {returnCurve && (
                  <path
                    d={returnCurve}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}

                {/* Borrow Curve (Lab Accent / Dark Slate) */}
                {borrowCurve && (
                  <path
                    d={borrowCurve}
                    fill="none"
                    stroke="#0F5C6E"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                )}

                {/* Points on Borrow Curve */}
                {borrowPoints.map((pt, i) => (
                  <circle
                    key={i}
                    cx={pt.x}
                    cy={pt.y}
                    r="3.5"
                    fill="#ffffff"
                    stroke="#0F5C6E"
                    strokeWidth="2"
                  />
                ))}
              </svg>

              {/* X-Axis Day Labels */}
              <div className="flex justify-between px-8 text-[11px] font-medium text-slate-400">
                {past7Days.map((d, i) => (
                  <span key={i} className="tnum">
                    {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Bottom Row: Recent borrows table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none">
        {/* Table Title */}
        <div className="border-b border-slate-100 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">Recent borrows</h2>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search borrower, ID, transaction..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
            />
          </div>

          {/* Filter scope buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100 p-1 text-xs">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'ACTIVE', label: 'Borrowed', dot: 'bg-amber-500' },
                  { id: 'OVERDUE', label: 'Overdue', dot: 'bg-red-500' },
                  { id: 'RETURNED', label: 'Returned', dot: 'bg-blue-500' },
                ] as const
              ).map((tab) => {
                const activeTab = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      activeTab
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {'dot' in tab && tab.dot && (
                      <span className={`h-1.5 w-1.5 rounded-full ${tab.dot}`} />
                    )}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Table Content */}
        {filteredTransactions.length === 0 ? (
          <EmptyState
            title="No borrow records match your filter"
            body={search ? `No transactions found matching "${search}".` : 'No transactions recorded under this filter.'}
            action={
              <Link to="/borrow" className="btn-primary mt-2 text-xs">
                Borrow items
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th scope="col" className="py-3.5 pl-6 pr-4">Transaction ID</th>
                  <th scope="col" className="px-4 py-3.5">Borrower Name</th>
                  <th scope="col" className="px-4 py-3.5">ID Number</th>
                  <th scope="col" className="px-4 py-3.5">Items</th>
                  <th scope="col" className="px-4 py-3.5">Borrow &amp; Due Date</th>
                  <th scope="col" className="px-4 py-3.5">Status</th>
                  <th scope="col" className="py-3.5 pl-2 pr-6 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedTransactions.map((t) => {
                  const item = t.item;

                  return (
                    <tr
                      key={t.transactionId}
                      className="transition-colors hover:bg-slate-50/60"
                    >
                      {/* Transaction ID */}
                      <td className="whitespace-nowrap py-4 pl-6 pr-4 font-mono text-sm font-semibold text-slate-800 tnum">
                        <Link
                          to={`/borrow/${t.transactionId}`}
                          className="hover:text-[#0F5C6E] hover:underline"
                        >
                          {t.transactionId}
                        </Link>
                      </td>

                      {/* Borrower Name */}
                      <td className="px-4 py-4">
                        <span className="block text-sm font-semibold text-slate-900">
                          {t.borrower.fullName}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {t.borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                          {t.borrower.course && <> &middot; {t.borrower.course}</>}
                          {t.borrower.yearLevel && <> ({t.borrower.yearLevel})</>}
                        </span>
                      </td>

                      {/* ID Number */}
                      <td className="whitespace-nowrap px-4 py-4 font-mono text-xs font-semibold text-slate-700 tnum">
                        {t.borrower.studentId}
                      </td>

                      {/* Items */}
                      <td className="px-4 py-4">
                        <span className="block max-w-[190px] truncate text-sm font-medium text-slate-800" title={item.name}>
                          {item.name}
                        </span>
                        <span className="mt-0.5 block font-mono text-[11px] text-slate-500 tnum">
                          {item.code}
                        </span>
                      </td>

                      {/* Borrow & Due Date */}
                      <td className="whitespace-nowrap px-4 py-4 tnum">
                        <div className="flex items-center gap-1.5">
                          <div>
                            <span className="block text-sm text-slate-800">
                              {new Date(t.borrowedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                            <span className="block text-[11px] text-slate-400">
                              {new Date(t.borrowedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })}
                            </span>
                          </div>
                          <span className="text-slate-300">&ndash;</span>
                          <div>
                            <span className="block text-sm text-slate-800">
                              {new Date(t.expectedReturnAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                            <span className="block text-[11px] text-slate-400">
                              {new Date(t.expectedReturnAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="whitespace-nowrap px-4 py-4">
                        <DashboardStatusPill
                          status={t.status}
                          expectedReturnAt={t.expectedReturnAt}
                        />
                      </td>

                      {/* Action */}
                      <td className="whitespace-nowrap py-4 pl-2 pr-6 text-right">
                        <Link
                          to={`/borrow/${t.transactionId}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                          title="View details"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 px-6 py-3.5 text-xs text-slate-500">
          <span>
            Page {currentPage} of {totalPages} &middot; Showing {Math.min(filteredTransactions.length, (currentPage - 1) * pageSize + 1)} to{' '}
            {Math.min(filteredTransactions.length, currentPage * pageSize)} of {filteredTransactions.length}
          </span>

          <div className="flex items-center gap-1 self-end sm:self-auto">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
              aria-label="First page"
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
              aria-label="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(totalPages)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
              aria-label="Last page"
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
