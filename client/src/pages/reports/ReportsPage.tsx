import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Search, X, ChevronDown, ChevronUp, FileSpreadsheet, FileText, RotateCcw, AlertTriangle,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { reportApi, qk, useCurrentSemester, useSemesters } from '../../features/queries';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { TableSkeleton, EmptyState, ErrorBanner } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { ExportSummaryDialog } from '../../components/reports/ExportSummaryDialog';
import { ExportInventoryDialog } from '../../components/reports/ExportInventoryDialog';
import { parseMonthValue, semesterMonthOptions, semesterRangeLabel } from '../../lib/semester';
import { friendlyError } from '../../constants';
import { toError } from '../../services/api/client';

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
  const now = useMemo(() => new Date(), []);
  const semestersQuery = useSemesters();
  const currentSemesterQuery = useCurrentSemester();
  const semesters = semestersQuery.data ?? [];

  // Filter States. The saved semester owns the report window; the month picker
  // only offers months the semester actually touches.
  const [selectedSemesterId, setSelectedSemesterId] = useState('');
  const [monthValue, setMonthValue] = useState('');
  const [kind, setKind] = useState<'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL'>('EQUIPMENT');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyBorrowed, setOnlyBorrowed] = useState(false);
  const isChemical = kind === 'CHEMICAL';
  const kindLabel = kind === 'EQUIPMENT' ? 'Equipment' : kind === 'APPARATUS' ? 'Apparatus' : 'Chemical';

  const selectedSemester = useMemo(
    () => semesters.find((semester) => semester.semesterId === selectedSemesterId) ?? null,
    [semesters, selectedSemesterId],
  );
  const monthOptions = useMemo(
    () => (selectedSemester ? semesterMonthOptions(selectedSemester) : []),
    [selectedSemester],
  );
  const monthParts = parseMonthValue(monthValue);
  const selectedMonth = monthOptions.find((option) => option.value === monthValue) ?? null;
  const isUpcoming = selectedSemester?.status === 'UPCOMING';
  // While the semester/month effects settle, avoid a flash of "No reportable
  // month" on a page that actually has data.
  const awaitingMonth = Boolean(
    selectedSemester && monthOptions.length > 0 && !selectedMonth,
  );
  // The month must also be one the semester actually offers, otherwise a
  // semester switch would briefly query an out-of-range month before the effect
  // below resets the picker.
  const hasReport = Boolean(
    selectedSemester && monthParts && selectedMonth && !isUpcoming,
  );

  // Table Sorting & Pagination
  const [sortKey, setSortKey] = useState<SortKey>('timesBorrowed');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Export Dialog State
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [inventoryPdfOpen, setInventoryPdfOpen] = useState(false);

  // If the selected semester/month becomes invalid (deleted, upcoming, or
  // switched), close the export dialog instead of letting it reappear later.
  useEffect(() => {
    if (!hasReport) setExportModalOpen(false);
  }, [hasReport]);

  // Prefer the semester covering today, then the most recent closed term.
  useEffect(() => {
    if (selectedSemesterId || semesters.length === 0 || currentSemesterQuery.isPending) return;
    const current = currentSemesterQuery.data &&
      semesters.some((semester) => semester.semesterId === currentSemesterQuery.data?.semesterId)
      ? currentSemesterQuery.data
      : null;
    const preferred =
      current ??
      semesters.find((semester) => semester.status === 'CLOSED') ??
      semesters[0];
    if (preferred) setSelectedSemesterId(preferred.semesterId);
  }, [
    selectedSemesterId,
    semesters,
    currentSemesterQuery.data,
    currentSemesterQuery.isPending,
  ]);

  // A deleted semester must not leave the selector pointing at a missing row.
  useEffect(() => {
    if (selectedSemesterId && !semesters.some((semester) => semester.semesterId === selectedSemesterId)) {
      setSelectedSemesterId('');
    }
  }, [semesters, selectedSemesterId]);

  // Keep the month inside the selected semester, defaulting to the current month
  // for an active term and to the last month for a closed one.
  useEffect(() => {
    if (!selectedSemester) {
      setMonthValue('');
      return;
    }
    const options = semesterMonthOptions(selectedSemester);
    setMonthValue((previous) => {
      if (options.length === 0) return '';
      if (options.some((option) => option.value === previous)) return previous;
      const currentValue = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      return (
        options.find((option) => option.value === currentValue) ??
        options[options.length - 1]
      ).value;
    });
  }, [selectedSemester, now]);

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
  }, [selectedSemesterId, monthValue, kind, onlyBorrowed]);

  const isFiltered = Boolean(debouncedSearch || onlyBorrowed);
  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setOnlyBorrowed(false);
    setPage(1);
  };

  // Query monthly summary data. The semester ID is part of the key so switching
  // terms cannot show a cached month from another semester.
  const monthlyQuery = useQuery({
    queryKey: qk.monthlyReport({
      semesterId: selectedSemester?.semesterId,
      year: monthParts?.year,
      month: monthParts?.month,
      kind,
      search: debouncedSearch,
    }),
    queryFn: () =>
      reportApi.monthlyItems({
        year: monthParts!.year,
        month: monthParts!.month,
        kind,
        search: debouncedSearch || undefined,
        semesterId: selectedSemester!.semesterId,
      }),
    enabled: hasReport,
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

  const periodLabel = awaitingMonth
    ? 'Loading month…'
    : selectedMonth?.label ?? 'No month selected';
  const monthlyError = monthlyQuery.isError
    ? friendlyError(toError(monthlyQuery.error).code, toError(monthlyQuery.error).message)
    : '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Reports &amp; Analytics"
        subtitle="Borrowing and chemical usage frequency by month of the selected semester. Opening and closing stock use the semester's real dates."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setInventoryPdfOpen(true)}
              className="inline-flex items-center gap-1.5"
            >
              <FileText className="h-4 w-4" />
              <span>Export Inventory PDF</span>
            </Button>
            <Button
              onClick={() => setExportModalOpen(true)}
              disabled={!hasReport}
              className="bg-[#0F5C6E] text-white hover:bg-[#0D4F5E]"
              title={hasReport ? 'Export this summary' : 'Select a semester and month first'}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Export Summary</span>
            </Button>
          </div>
        }
      />

      {currentSemesterQuery.isSuccess && !currentSemesterQuery.data && (
        <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">No semester covers today.</p>
              <p className="mt-0.5 text-amber-900/80">
                Past reports still open, but staff cannot record new borrowing.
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

      {/* Main Table Card: Monthly Borrowing Summary */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none">
        {/* Table Filter Controls Toolbar */}
        <div className="space-y-4 border-b border-slate-100 p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {isChemical ? 'Monthly Chemical Usage by Item' : 'Monthly Borrowing Frequency by Item'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Period: <span className="font-semibold text-slate-800">{periodLabel}</span>
                {selectedSemester && (
                  <>
                    {' '}&middot; <span className="font-semibold text-slate-700">{selectedSemester.label}</span>
                    {' '}&middot; {semesterRangeLabel(selectedSemester)}
                  </>
                )}
                {' '}&middot; {totalItems} items matching filters
              </p>
            </div>

            {/* Quick Registry Switcher */}
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-neutral-200/80 bg-neutral-50 p-1"
              role="radiogroup"
              aria-label="Filter items by registry"
            >
              {(['EQUIPMENT', 'APPARATUS', 'CHEMICAL'] as const).map((k) => (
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
                  {k === 'EQUIPMENT' ? 'Equipment' : k === 'APPARATUS' ? 'Apparatus' : 'Chemicals'}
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
                  placeholder={isChemical ? 'Search chemical name or code...' : 'Search item name or code...'}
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

              {/* Semester Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-500">Semester:</span>
                <select
                  aria-label="Semester"
                  value={selectedSemesterId}
                  onChange={(e) => setSelectedSemesterId(e.target.value)}
                  disabled={semestersQuery.isPending || semesters.length === 0}
                  className="max-w-[270px] rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-800 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
                >
                  {semesters.length === 0 ? (
                    <option value="">No semesters</option>
                  ) : (
                    semesters.map((semester) => (
                      <option key={semester.semesterId} value={semester.semesterId}>
                        {semester.label} ({semester.status.toLowerCase()})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Month inside the selected semester */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-500">Month:</span>
                <select
                  aria-label="Report month"
                  value={monthValue}
                  onChange={(e) => setMonthValue(e.target.value)}
                  disabled={monthOptions.length === 0}
                  className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-800 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
                >
                  {monthOptions.length === 0 ? (
                    <option value="">No months</option>
                  ) : (
                    monthOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}{option.partial ? ' (partial)' : ''}
                      </option>
                    ))
                  )}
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
              <span>Only show {isChemical ? 'used' : 'borrowed'} items</span>
            </label>
          </div>
        </div>

        {/* Table Body */}
        {semestersQuery.isPending ? (
          <div className="p-6">
            <TableSkeleton rows={8} cols={8} />
          </div>
        ) : semestersQuery.isError ? (
          <div className="p-6">
            <ErrorBanner
              message="Could not load semesters."
              onRetry={() => semestersQuery.refetch()}
            />
          </div>
        ) : semesters.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <EmptyState
              title="Create a semester first"
              body="Monthly reports use the university's saved term dates. Add a semester before viewing borrowed-item frequency."
              action={
                <Link
                  to="/semesters"
                  className="btn-primary mt-2 inline-flex items-center gap-2 text-xs"
                >
                  Go to Semesters
                </Link>
              }
            />
          </div>
        ) : isUpcoming ? (
          <div className="p-10 text-center text-slate-500">
            <EmptyState
              title="This semester has not started"
              body="Choose an active or closed semester, or edit this one to set the correct dates."
            />
          </div>
        ) : !selectedSemester || awaitingMonth ? (
          <div className="p-6">
            <TableSkeleton rows={8} cols={8} />
          </div>
        ) : !hasReport ? (
          <div className="p-10 text-center text-slate-500">
            <EmptyState
              title="No reportable month"
              body="This semester does not have a month inside its date range yet."
            />
          </div>
        ) : monthlyQuery.isPending ? (
          <div className="p-6">
            <TableSkeleton rows={8} cols={8} />
          </div>
        ) : monthlyQuery.isError ? (
          <div className="p-6">
            <ErrorBanner
              message={monthlyError || 'Cannot load monthly summary report.'}
              onRetry={() => monthlyQuery.refetch()}
            />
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
                    {sortButton('totalUnits', isChemical ? 'Remaining' : 'Units', 'right')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w1')}
                    className="px-2 py-4 text-center"
                    title={isChemical ? `Week 1: Days 1-7. Amount used in each chemical\u2019s unit.` : `Week 1: Days 1-7. Number of borrow transactions.`}
                  >
                    {sortButton('w1', 'W1', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w2')}
                    className="px-2 py-4 text-center"
                    title={isChemical ? `Week 2: Days 8-14. Amount used in each chemical\u2019s unit.` : `Week 2: Days 8-14. Number of borrow transactions.`}
                  >
                    {sortButton('w2', 'W2', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w3')}
                    className="px-2 py-4 text-center"
                    title={isChemical ? `Week 3: Days 15-21. Amount used in each chemical\u2019s unit.` : `Week 3: Days 15-21. Number of borrow transactions.`}
                  >
                    {sortButton('w3', 'W3', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w4')}
                    className="px-2 py-4 text-center"
                    title={isChemical ? `Week 4: Days 22-28. Amount used in each chemical\u2019s unit.` : `Week 4: Days 22-28. Number of borrow transactions.`}
                  >
                    {sortButton('w4', 'W4', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('w5')}
                    className="px-2 py-4 text-center"
                    title={isChemical ? `Week 5: Days 29-end. Amount used in each chemical\u2019s unit.` : `Week 5: Days 29-end. Number of borrow transactions.`}
                  >
                    {sortButton('w5', 'W5', 'center')}
                  </th>

                  <th
                    scope="col"
                    aria-sort={ariaSort('timesBorrowed')}
                    className="py-4 pl-3 pr-5 text-center"
                    title={isChemical
                      ? 'Amount used in the selected month, in each chemical’s own unit.'
                      : 'Number of borrow transactions. For apparatus, one borrow of multiple pieces counts once.'}
                  >
                    {sortButton('timesBorrowed', isChemical ? 'Total Used' : 'Times Borrowed', 'center')}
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
                          to={`/inventory?kind=${item.itemKind}&search=${encodeURIComponent(item.code)}`}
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
                              : item.itemKind === 'APPARATUS'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                                : 'bg-amber-50 text-amber-700 border border-amber-200/80'
                          }`}
                        >
                          {item.itemKind === 'EQUIPMENT' ? 'Equipment' : item.itemKind === 'APPARATUS' ? 'Apparatus' : 'Chemical'}
                        </span>
                      </td>

                      {/* Total Units */}
                      <td className="whitespace-nowrap px-2 py-4 text-right font-mono text-xs text-slate-600 tnum">
                        {item.totalUnits}{isChemical && item.unit ? ` ${item.unit === 'ML' ? 'mL' : 'g'}` : ''}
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
                          title={isChemical ? 'Amount used in the selected month' : 'Number of borrow transactions'}
                          className={`inline-flex min-w-8 items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold tnum ${
                            item.timesBorrowed > 0
                              ? 'bg-[#0F5C6E]/10 text-[#0F5C6E]'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {item.timesBorrowed}{isChemical && item.unit ? ` ${item.unit === 'ML' ? 'mL' : 'g'}` : ''}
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
          pageSizeOptions={[10, 25, 50, 100]}
        />
      </div>

      {exportModalOpen && selectedSemester && monthParts && (
        <ExportSummaryDialog
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          semester={selectedSemester}
          initialMonthValue={monthValue}
          initialKind={kind}
        />
      )}

      {inventoryPdfOpen && (
        <ExportInventoryDialog
          open={inventoryPdfOpen}
          onClose={() => setInventoryPdfOpen(false)}
          initialKind={kind}
        />
      )}
    </div>
  );
}
