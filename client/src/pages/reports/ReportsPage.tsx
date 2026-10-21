import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Download, Search, X, ArrowUpDown, ArrowUp, ArrowDown,
  CheckCircle2, FileSpreadsheet,
} from 'lucide-react';
import { reportApi, qk } from '../../features/queries';
import { toError } from '../../services/api/client';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { TableSkeleton, EmptyState } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type SortKey = 'code' | 'name' | 'totalUnits' | 'timesBorrowed' | 'activeCount' | 'returnedCount' | 'overdueCount';

export function ReportsPage() {
  const push = useUiStore((s) => s.push);
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1-12

  // Filter States
  const [year, setYear] = useState<number>(currentYear);
  const [month, setMonth] = useState<number | null>(currentMonth);
  const [kind, setKind] = useState<'ALL' | 'EQUIPMENT' | 'APPARATUS'>('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyBorrowed, setOnlyBorrowed] = useState(false);

  // Table Sorting & Pagination
  const [sortKey, setSortKey] = useState<SortKey>('timesBorrowed');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Export Loading States
  const [exportingSummary, setExportingSummary] = useState(false);
  const [exportingHistory, setExportingHistory] = useState(false);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [year, month, kind, onlyBorrowed]);

  // Query monthly summary data
  const monthlyQuery = useQuery({
    queryKey: qk.monthlyReport({ year, month: month ?? undefined, kind, search: debouncedSearch }),
    queryFn: () =>
      reportApi.monthlyItems({
        year,
        month: month ?? undefined,
        kind,
        search: debouncedSearch || undefined,
      }),
  });

  // Query most borrowed items for quick glance
  const mostQuery = useQuery({
    queryKey: qk.mostBorrowed,
    queryFn: reportApi.mostBorrowed,
  });

  // Query overdue items for quick glance
  const overdueQuery = useQuery({
    queryKey: ['reports', 'overdue'],
    queryFn: reportApi.overdue,
  });

  // Export monthly summary Excel
  const handleExportMonthlyExcel = async () => {
    setExportingSummary(true);
    push({ kind: 'info', title: 'Generating monthly summary report…' });
    try {
      const blob = await reportApi.downloadMonthlyExcel({
        year,
        month: month ?? undefined,
        kind: kind !== 'ALL' ? kind : undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const monthSuffix = month ? `-${SHORT_MONTHS[month - 1]}` : '-full-year';
      a.download = `labtrack-monthly-summary-${year}${monthSuffix}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      push({ kind: 'success', title: 'Monthly summary report downloaded.' });
    } catch (e) {
      push({ kind: 'error', title: 'Export failed.', body: toError(e).message });
    } finally {
      setExportingSummary(false);
    }
  };

  // Export full transaction history Excel
  const handleExportHistoryExcel = async () => {
    setExportingHistory(true);
    push({ kind: 'info', title: 'Generating transaction history…' });
    try {
      const blob = await reportApi.downloadHistory();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'labtrack-borrowing-history.xlsx';
      a.click();
      URL.revokeObjectURL(url);
      push({ kind: 'success', title: 'Full history downloaded.' });
    } catch (e) {
      push({ kind: 'error', title: 'Export failed.', body: toError(e).message });
    } finally {
      setExportingHistory(false);
    }
  };

  // Filter and sort items for the table
  const filteredAndSortedItems = useMemo(() => {
    const raw = monthlyQuery.data?.items ?? [];
    let list = raw;

    if (onlyBorrowed) {
      list = list.filter((it) => it.timesBorrowed > 0);
    }

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'code' || sortKey === 'name') {
        cmp = a[sortKey].localeCompare(b[sortKey]);
      } else {
        cmp = (a[sortKey] || 0) - (b[sortKey] || 0);
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [monthlyQuery.data?.items, onlyBorrowed, sortKey, sortOrder]);

  // Paginated items
  const totalItems = filteredAndSortedItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredAndSortedItems.slice(start, start + pageSize);
  }, [filteredAndSortedItems, currentPage, pageSize]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortOrder('desc');
    }
  };

  const periodLabel = month ? `${MONTH_NAMES[month - 1]} ${year}` : `Full Year ${year}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Reports &amp; Analytics"
        subtitle="Monthly borrowing frequency and utilization summary across all inventory items"
        action={
          <div className="flex items-center gap-2.5">
            <Button
              onClick={handleExportMonthlyExcel}
              disabled={exportingSummary || monthlyQuery.isPending}
              className="bg-[#0F5C6E] text-white hover:bg-[#0D4F5E]"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{exportingSummary ? 'Exporting…' : 'Export Monthly Summary'}</span>
            </Button>
            <button
              type="button"
              onClick={handleExportHistoryExcel}
              disabled={exportingHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
              title="Download entire borrowing log"
            >
              <Download className="h-4 w-4 text-slate-500" />
              <span>All History</span>
            </button>
          </div>
        }
      />

      {/* Main Table Card: Monthly Borrowing Summary */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none">
        {/* Table Filter Controls Toolbar */}
        <div className="border-b border-slate-100 p-5 space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Monthly Borrowing Frequency by Item
              </h2>
              <p className="text-xs text-slate-500">
                Period: <span className="font-semibold text-slate-800">{periodLabel}</span> &middot;{' '}
                {totalItems} items matching filters
              </p>
            </div>

            {/* Quick Registry Switcher */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(['ALL', 'EQUIPMENT', 'APPARATUS'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`rounded-lg px-3 py-1.5 transition-colors ${
                    kind === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {k === 'ALL' ? 'All Registries' : k === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'}
                </button>
              ))}
            </div>
          </div>

          {/* Second Row of Filters: Month Picker, Year Picker, Search, Toggle */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {/* Year Selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500">Year:</span>
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0F5C6E] focus:outline-none"
              >
                {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            {/* Month Selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500">Month:</span>
              <select
                value={month === null ? 'ALL' : String(month)}
                onChange={(e) => setMonth(e.target.value === 'ALL' ? null : Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0F5C6E] focus:outline-none"
              >
                <option value="ALL">All Months (Full Year)</option>
                {MONTH_NAMES.map((mName, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            </div>

            {/* Search Box */}
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search item name or code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-8 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0F5C6E] focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Only items with borrows toggle */}
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none ml-auto">
              <input
                type="checkbox"
                checked={onlyBorrowed}
                onChange={(e) => setOnlyBorrowed(e.target.checked)}
                className="rounded border-slate-300 text-[#0F5C6E] focus:ring-[#0F5C6E]"
              />
              <span>Only show borrowed items</span>
            </label>
          </div>
        </div>

        {/* Table Body */}
        {monthlyQuery.isPending ? (
          <div className="p-6">
            <TableSkeleton rows={8} cols={7} />
          </div>
        ) : monthlyQuery.isError ? (
          <div className="p-8 text-center text-xs text-red-600">
            Cannot load monthly summary report. Please try again.
          </div>
        ) : paginatedItems.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <EmptyState
              title="No items found"
              body="No inventory items match the selected period and search filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/75 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th
                    scope="col"
                    onClick={() => handleSort('code')}
                    className="cursor-pointer py-3.5 pl-6 pr-4 hover:text-slate-900"
                  >
                    <div className="flex items-center gap-1">
                      <span>Code</span>
                      {sortKey === 'code' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('name')}
                    className="cursor-pointer px-4 py-3.5 hover:text-slate-900"
                  >
                    <div className="flex items-center gap-1">
                      <span>Item Name</span>
                      {sortKey === 'name' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </div>
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Registry
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('totalUnits')}
                    className="cursor-pointer px-4 py-3.5 text-right hover:text-slate-900"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Units</span>
                      {sortKey === 'totalUnits' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('timesBorrowed')}
                    className="cursor-pointer px-4 py-3.5 text-center hover:text-slate-900"
                  >
                    <div className="flex items-center justify-center gap-1 text-[#0F5C6E]">
                      <span>Times Borrowed</span>
                      {sortKey === 'timesBorrowed' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      )}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('activeCount')}
                    className="cursor-pointer px-4 py-3.5 text-center hover:text-slate-900"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Active</span>
                      {sortKey === 'activeCount' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('returnedCount')}
                    className="cursor-pointer px-4 py-3.5 text-center hover:text-slate-900"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Returned</span>
                      {sortKey === 'returnedCount' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('overdueCount')}
                    className="cursor-pointer px-4 py-3.5 text-center hover:text-slate-900"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Overdue</span>
                      {sortKey === 'overdueCount' ? (
                        sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </div>
                  </th>
                  <th scope="col" className="py-3.5 pl-4 pr-6 text-center">
                    12-Month Distribution
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedItems.map((item) => {
                  const maxMonthly = Math.max(1, ...item.monthlyCounts);

                  return (
                    <tr key={`${item.itemKind}-${item.itemId}`} className="transition-colors hover:bg-slate-50/60">
                      {/* Code */}
                      <td className="whitespace-nowrap py-3.5 pl-6 pr-4 font-mono text-xs font-semibold text-slate-800 tnum">
                        <Link
                          to={`/inventory?search=${encodeURIComponent(item.code)}`}
                          className="hover:text-[#0F5C6E] hover:underline"
                          title="View catalog in Inventory"
                        >
                          {item.code}
                        </Link>
                      </td>

                      {/* Name */}
                      <td className="px-4 py-3.5">
                        <span className="block font-semibold text-slate-900">{item.name}</span>
                        <span className="block text-[11px] text-slate-400">
                          {item.itemKind === 'EQUIPMENT' ? 'Serialized Instrument' : 'General Laboratory Container'}
                        </span>
                      </td>

                      {/* Registry */}
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            item.itemKind === 'EQUIPMENT'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          }`}
                        >
                          {item.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'}
                        </span>
                      </td>

                      {/* Total Units */}
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs text-slate-600 tnum">
                        {item.totalUnits}
                      </td>

                      {/* Times Borrowed */}
                      <td className="whitespace-nowrap px-4 py-3.5 text-center">
                        <span
                          className={`inline-flex min-w-8 items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold tnum ${
                            item.timesBorrowed > 0
                              ? 'bg-[#0F5C6E]/10 text-[#0F5C6E]'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {item.timesBorrowed}
                        </span>
                      </td>

                      {/* Active Count */}
                      <td className="whitespace-nowrap px-4 py-3.5 text-center font-mono text-xs text-slate-700 tnum">
                        {item.activeCount > 0 ? (
                          <span className="font-semibold text-amber-900">{item.activeCount}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Returned Count */}
                      <td className="whitespace-nowrap px-4 py-3.5 text-center font-mono text-xs text-slate-700 tnum">
                        {item.returnedCount > 0 ? (
                          <span className="font-semibold text-emerald-800">{item.returnedCount}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Overdue Count */}
                      <td className="whitespace-nowrap px-4 py-3.5 text-center">
                        {item.overdueCount > 0 ? (
                          <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700 tnum">
                            {item.overdueCount}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-mono text-xs">0</span>
                        )}
                      </td>

                      {/* 12-Month Sparkline Bars */}
                      <td className="whitespace-nowrap py-3.5 pl-4 pr-6">
                        <div className="flex items-end justify-center gap-0.5 h-6 w-36 mx-auto" title="Borrowing counts Jan-Dec">
                          {item.monthlyCounts.map((cnt, idx) => {
                            const isCurrentMonth = month ? idx + 1 === month : false;
                            const heightPct = cnt === 0 ? 10 : Math.max(20, Math.round((cnt / maxMonthly) * 100));

                            return (
                              <div
                                key={idx}
                                className="group/bar relative flex-1 flex flex-col items-center justify-end h-full"
                              >
                                <div
                                  style={{ height: `${heightPct}%` }}
                                  className={`w-full rounded-t-sm transition-all ${
                                    isCurrentMonth
                                      ? 'bg-[#0F5C6E]'
                                      : cnt > 0
                                        ? 'bg-slate-400 hover:bg-[#0F5C6E]'
                                        : 'bg-slate-100'
                                  }`}
                                />
                                {/* Tooltip on hover */}
                                <span className="pointer-events-none absolute -top-7 hidden group-hover/bar:block z-20 rounded bg-slate-900 px-1.5 py-0.5 text-[9px] font-semibold text-white whitespace-nowrap shadow">
                                  {SHORT_MONTHS[idx]}: {cnt}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
          pageSizeOptions={[10, 25, 50]}
        />
      </div>

      {/* Secondary Row: Top 5 Most Borrowed + Overdue Attention */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Most Borrowed Overall */}
        <section className="card p-5" aria-label="Most borrowed overall">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">All-Time Most Borrowed</h3>
              <p className="text-[11px] text-slate-400">Historical top laboratory instruments</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              Top 10
            </span>
          </div>

          {mostQuery.isPending ? (
            <div className="py-4">
              <TableSkeleton rows={4} cols={2} />
            </div>
          ) : (mostQuery.data ?? []).length === 0 ? (
            <div className="py-6">
              <EmptyState title="No borrowing records yet" />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {mostQuery.data!.slice(0, 5).map((m: any, idx: number) => (
                <li key={m.itemId || idx} className="flex items-center justify-between py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <Link
                        to={`/inventory?search=${encodeURIComponent(m.code)}`}
                        className="truncate block font-semibold text-slate-900 hover:text-[#0F5C6E]"
                      >
                        {m.name ?? 'Unknown item'}
                      </Link>
                      <span className="font-mono text-[11px] text-slate-400">{m.code}</span>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#0F5C6E]/10 px-2.5 py-0.5 text-xs font-bold text-[#0F5C6E] tnum">
                    {m.timesBorrowed} {m.timesBorrowed === 1 ? 'borrow' : 'borrows'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Overdue Items Alert List */}
        <section className="card p-5" aria-label="Overdue items">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Overdue Returns</h3>
              <p className="text-[11px] text-slate-400">Items past scheduled return dates requiring follow-up</p>
            </div>
            {(overdueQuery.data ?? []).length > 0 && (
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                {overdueQuery.data!.length} overdue
              </span>
            )}
          </div>

          {overdueQuery.isPending ? (
            <div className="py-4">
              <TableSkeleton rows={4} cols={3} />
            </div>
          ) : (overdueQuery.data ?? []).length === 0 ? (
            <div className="py-8 text-center text-slate-500">
              <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 mb-2">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <p className="text-xs font-semibold text-slate-800">Nothing overdue</p>
              <p className="text-[11px] text-slate-400 mt-0.5">All outstanding items are within their return dates.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {overdueQuery.data!.slice(0, 5).map((t) => (
                <li key={t.transactionId} className="flex items-center justify-between py-2.5 gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Link
                        to={`/borrow/${t.transactionId}`}
                        className="font-mono text-xs font-bold text-[#0F5C6E] hover:underline"
                      >
                        {t.transactionId}
                      </Link>
                      <span className="text-slate-300">&middot;</span>
                      <span className="truncate font-semibold text-slate-900">{t.item.name}</span>
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {t.borrower.fullName} &middot;{' '}
                      <span className="text-red-600 font-medium">
                        Due {new Date(t.expectedReturnAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={`/returns/${t.transactionId}`}
                      className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      Return
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
