import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Search, X, ChevronDown, ChevronUp, FileSpreadsheet, RotateCcw,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { reportApi, qk } from '../../features/queries';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { TableSkeleton, EmptyState } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { ExportSummaryDialog } from '../../components/reports/ExportSummaryDialog';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

type SortKey =
  | 'code'
  | 'name'
  | 'totalUnits'
  | 'w1'
  | 'w2'
  | 'w3'
  | 'w4'
  | 'w5'
  | 'timesBorrowed';

export function ReportsPage() {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1-12

  // Filter States
  const [year, setYear] = useState<number>(currentYear);
  const [month, setMonth] = useState<number>(currentMonth);
  const [kind, setKind] = useState<'EQUIPMENT' | 'APPARATUS'>('EQUIPMENT');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyBorrowed, setOnlyBorrowed] = useState(false);

  // Table Sorting & Pagination
  const [sortKey, setSortKey] = useState<SortKey>('timesBorrowed');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Export Dialog State
  const [exportModalOpen, setExportModalOpen] = useState(false);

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

  const isFiltered = Boolean(debouncedSearch || onlyBorrowed);
  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setOnlyBorrowed(false);
    setPage(1);
  };

  // Query monthly summary data
  const monthlyQuery = useQuery({
    queryKey: qk.monthlyReport({ year, month, kind, search: debouncedSearch }),
    queryFn: () =>
      reportApi.monthlyItems({
        year,
        month,
        kind,
        search: debouncedSearch || undefined,
      }),
  });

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
      } else if (sortKey === 'w1') {
        cmp = (a.weeklyCounts?.[0] || 0) - (b.weeklyCounts?.[0] || 0);
      } else if (sortKey === 'w2') {
        cmp = (a.weeklyCounts?.[1] || 0) - (b.weeklyCounts?.[1] || 0);
      } else if (sortKey === 'w3') {
        cmp = (a.weeklyCounts?.[2] || 0) - (b.weeklyCounts?.[2] || 0);
      } else if (sortKey === 'w4') {
        cmp = (a.weeklyCounts?.[3] || 0) - (b.weeklyCounts?.[3] || 0);
      } else if (sortKey === 'w5') {
        cmp = (a.weeklyCounts?.[4] || 0) - (b.weeklyCounts?.[4] || 0);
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
    setPage(1);
  };

  const sortIcon = (field: SortKey) => {
    if (sortKey !== field) return <ChevronDown className="h-3.5 w-3.5 opacity-30" aria-hidden />;
    return sortOrder === 'asc'
      ? <ChevronUp className="h-3.5 w-3.5 text-blue-600" aria-hidden />
      : <ChevronDown className="h-3.5 w-3.5 text-blue-600" aria-hidden />;
  };

  const ariaSort = (field: SortKey) =>
    sortKey !== field ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending';

  const sortButton = (field: SortKey, label: string, align: 'left' | 'center' | 'right' = 'left') => (
    <button
      type="button"
      onClick={() => handleSort(field)}
      className={cn(
        'flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 transition-colors hover:text-slate-700',
        align === 'center' && 'mx-auto justify-center',
        align === 'right' && 'ml-auto justify-end',
      )}
    >
      <span>{label}</span>
      {sortIcon(field)}
    </button>
  );

  const periodLabel = `${MONTH_NAMES[month - 1]} ${year}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Reports &amp; Analytics"
        subtitle="Monthly borrowing frequency and utilization summary across all inventory items"
        action={
          <Button
            onClick={() => setExportModalOpen(true)}
            className="bg-[#0F5C6E] text-white hover:bg-[#0D4F5E]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Export Monthly Summary</span>
          </Button>
        }
      />

      {/* Main Table Card: Monthly Borrowing Summary */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none">
        {/* Table Filter Controls Toolbar */}
        <div className="space-y-4 border-b border-slate-100 p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Monthly Borrowing Frequency by Item
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Period: <span className="font-semibold text-slate-800">{periodLabel}</span> &middot;{' '}
                {totalItems} items matching filters
              </p>
            </div>

            {/* Quick Registry Switcher */}
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-neutral-200/80 bg-neutral-50 p-1"
              role="radiogroup"
              aria-label="Filter items by registry"
            >
              {(['EQUIPMENT', 'APPARATUS'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 ${
                    kind === k
                      ? 'bg-white text-neutral-900 shadow-sm'
                      : 'text-neutral-500 hover:text-neutral-800'
                  }`}
                >
                  {k === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'}
                </button>
              ))}
            </div>
          </div>

          {/* Second Row of Filters: Search, Year, Month, Reset, Toggle */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              {/* Search Box */}
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
                <input
                  type="text"
                  aria-label="Search inventory items"
                  placeholder="Search item name or code..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoComplete="off"
                  className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 pl-10 pr-8 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-neutral-500 hover:text-neutral-900"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>

              {/* Year Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-500">Year:</span>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-800 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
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
                  value={String(month)}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-800 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
                >
                  {MONTH_NAMES.map((mName, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
              </div>

              {isFiltered && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 transition-colors hover:text-neutral-900"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {/* Only items with borrows toggle */}
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none sm:ml-auto">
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
            <TableSkeleton rows={8} cols={8} />
          </div>
        ) : monthlyQuery.isError ? (
          <div className="p-8 text-center text-xs text-red-600">
            Cannot load monthly summary report. Please try again.
          </div>
        ) : paginatedItems.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <EmptyState
              title={isFiltered ? 'No matching items' : 'No items found'}
              body={
                isFiltered
                  ? 'Try clearing your search query or adjusting your filters.'
                  : 'No inventory items match the selected period and search filters.'
              }
              action={
                isFiltered ? (
                  <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left">
              <thead>
                <tr className="select-none border-b border-slate-100">
                  <th scope="col" aria-sort={ariaSort('code')} className="py-4 pl-5 pr-3">
                    {sortButton('code', 'Code')}
                  </th>

                  <th scope="col" aria-sort={ariaSort('name')} className="px-3 py-4">
                    {sortButton('name', 'Item Description')}
                  </th>

                  <th scope="col" className="px-2 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>Registry</span>
                  </th>

                  <th scope="col" aria-sort={ariaSort('totalUnits')} className="px-2 py-4 text-right">
                    {sortButton('totalUnits', 'Units', 'right')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w1')}
                    className="px-2 py-4 text-center"
                    title="Week 1: Days 1-7. Number of borrow transactions."
                  >
                    {sortButton('w1', 'W1', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w2')}
                    className="px-2 py-4 text-center"
                    title="Week 2: Days 8-14. Number of borrow transactions."
                  >
                    {sortButton('w2', 'W2', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w3')}
                    className="px-2 py-4 text-center"
                    title="Week 3: Days 15-21. Number of borrow transactions."
                  >
                    {sortButton('w3', 'W3', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w4')}
                    className="px-2 py-4 text-center"
                    title="Week 4: Days 22-28. Number of borrow transactions."
                  >
                    {sortButton('w4', 'W4', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w5')}
                    className="px-2 py-4 text-center"
                    title="Week 5: Days 29-end. Number of borrow transactions."
                  >
                    {sortButton('w5', 'W5', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('timesBorrowed')}
                    className="py-4 pl-3 pr-5 text-center"
                    title="Number of borrow transactions. For apparatus, one borrow of multiple pieces counts once."
                  >
                    {sortButton('timesBorrowed', 'Times Borrowed', 'center')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedItems.map((item) => {
                  return (
                    <tr key={`${item.itemKind}-${item.itemId}`} className="transition-colors hover:bg-slate-50/60">
                      {/* Code */}
                      <td className="whitespace-nowrap py-4 pl-5 pr-3 font-mono text-xs font-semibold text-slate-800 tnum">
                        <Link
                          to={`/inventory?search=${encodeURIComponent(item.code)}`}
                          className="hover:text-[#0F5C6E] hover:underline"
                          title="View catalog in Inventory"
                        >
                          {item.code}
                        </Link>
                      </td>

                      {/* Name */}
                      <td className="px-3 py-4">
                        <span className="block font-semibold text-slate-900">{item.name}</span>
                      </td>

                      {/* Registry */}
                      <td className="whitespace-nowrap px-2 py-4">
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
                      <td className="whitespace-nowrap px-2 py-4 text-right font-mono text-xs text-slate-600 tnum">
                        {item.totalUnits}
                      </td>

                      {/* Week 1 */}
                      <td className="whitespace-nowrap px-2 py-4 text-center font-mono text-xs text-slate-700 tnum">
                        {item.weeklyCounts?.[0] > 0 ? (
                          <span className="font-semibold text-slate-900">{item.weeklyCounts[0]}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Week 2 */}
                      <td className="whitespace-nowrap px-2 py-4 text-center font-mono text-xs text-slate-700 tnum">
                        {item.weeklyCounts?.[1] > 0 ? (
                          <span className="font-semibold text-slate-900">{item.weeklyCounts[1]}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Week 3 */}
                      <td className="whitespace-nowrap px-2 py-4 text-center font-mono text-xs text-slate-700 tnum">
                        {item.weeklyCounts?.[2] > 0 ? (
                          <span className="font-semibold text-slate-900">{item.weeklyCounts[2]}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Week 4 */}
                      <td className="whitespace-nowrap px-2 py-4 text-center font-mono text-xs text-slate-700 tnum">
                        {item.weeklyCounts?.[3] > 0 ? (
                          <span className="font-semibold text-slate-900">{item.weeklyCounts[3]}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Week 5 */}
                      <td className="whitespace-nowrap px-2 py-4 text-center font-mono text-xs text-slate-700 tnum">
                        {item.weeklyCounts?.[4] > 0 ? (
                          <span className="font-semibold text-slate-900">{item.weeklyCounts[4]}</span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      {/* Borrow transactions; apparatus pieces are not multiplied. */}
                      <td className="whitespace-nowrap py-4 pl-3 pr-5 text-center">
                        <span
                          title="Number of borrow transactions"
                          className={`inline-flex min-w-8 items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold tnum ${
                            item.timesBorrowed > 0
                              ? 'bg-[#0F5C6E]/10 text-[#0F5C6E]'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {item.timesBorrowed}
                        </span>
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

      {exportModalOpen && (
        <ExportSummaryDialog
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          initialYear={year}
          initialMonth={month}
          initialKind={kind}
        />
      )}
    </div>
  );
}
