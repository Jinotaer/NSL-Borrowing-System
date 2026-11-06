import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FlaskConical, Plus, Search, X } from 'lucide-react';
import { useChemicalUsages } from '../../features/queries';
import type { ChemicalTransaction } from '../../types';
import { PageHeader } from '../../components/layout/shell';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { Button } from '../../components/ui/controls';

const unitLabel = (unit: ChemicalTransaction['lines'][number]['unit']) =>
  unit === 'ML' ? 'mL' : 'g';

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * Read-only ledger. Chemicals are recorded through the Borrow flow so one
 * checkout writes the loans and the usage receipt together.
 */
export function ChemicalUsagePage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const usages = useChemicalUsages({
    page,
    limit: pageSize,
    ...(search.trim() ? { search: search.trim() } : {}),
  });
  const filtered = search.trim().length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chemical Usage"
        subtitle="Receipts recorded when chemicals are taken in the Borrow flow."
        action={
          <Link to="/borrow" className="btn-primary inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" />
            <span>Record in Borrow</span>
          </Link>
        }
      />

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-none">
        <div className="space-y-4 p-5 pb-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">Chemical Usage Records</h2>
            <span className="text-xs text-slate-500 tnum">
              {usages.data?.total ?? 0} usage{(usages.data?.total ?? 0) === 1 ? '' : 's'}
            </span>
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input
              type="text"
              aria-label="Search chemical usage"
              placeholder="Search receipt, borrower, or chemical..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              autoComplete="off"
              className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 pl-10 pr-8 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
            />
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(''); setPage(1); }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-neutral-500 hover:text-neutral-900"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        </div>
        {usages.isPending ? (
          <div className="p-4"><TableSkeleton cols={7} rows={5} /></div>
        ) : usages.isError ? (
          <div className="p-4"><ErrorBanner message="Cannot load chemical usage from the local service." onRetry={() => usages.refetch()} /></div>
        ) : (usages.data?.items.length ?? 0) === 0 ? (
          <div className="p-8">
            <EmptyState
              title={filtered ? 'No matching usage records' : 'No chemical usage recorded yet'}
              body={
                filtered
                  ? 'Try a different receipt, borrower, or chemical name.'
                  : 'Record chemicals together with a borrowing. Stock is deducted immediately and appears here.'
              }
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => { setSearch(''); setPage(1); }}
                    className="mt-2 text-xs"
                  >
                    Clear search
                  </Button>
                ) : (
                  <Link to="/borrow" className="btn-primary mt-2 inline-flex items-center gap-1.5 text-xs">
                    <FlaskConical className="h-3.5 w-3.5" />
                    Go to Borrow
                  </Link>
                )
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-left">
              <thead>
                <tr className="select-none border-b border-slate-100">
                  <th scope="col" className="py-4 pl-5 pr-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Receipt ID
                  </th>
                  <th scope="col" className="px-4 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Chemical
                  </th>
                  <th scope="col" className="px-4 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Amount
                  </th>
                  <th scope="col" className="px-4 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Borrower Name
                  </th>
                  <th scope="col" className="px-4 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    ID Number
                  </th>
                  <th scope="col" className="px-4 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Recorded by
                  </th>
                  <th scope="col" className="py-4 pl-4 pr-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Date
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usages.data!.items.flatMap((usage) =>
                  usage.lines.map((line) => (
                    <tr
                      key={`${usage.transactionId}-${line.chemicalId}`}
                      className="transition-colors duration-150 hover:bg-slate-50/70"
                    >
                      <td className="py-4 pl-5 pr-4 align-top">
                        <span className="block font-mono text-sm font-semibold text-slate-800 tnum">
                          {usage.transactionId}
                        </span>
                        {usage.purpose && (
                          <span
                            className="mt-0.5 block max-w-[180px] truncate text-xs text-slate-500"
                            title={usage.purpose}
                          >
                            For: {usage.purpose}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-4 align-top">
                        <span
                          className="block max-w-[220px] truncate text-sm font-medium text-slate-800"
                          title={line.name}
                        >
                          {line.name}
                        </span>
                        <span className="mt-0.5 block font-mono text-[11px] text-slate-400 tnum">
                          {line.code}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-4 py-4 align-top">
                        <span className="font-mono text-sm font-semibold text-slate-700 tnum">
                          {line.amount} {unitLabel(line.unit)}
                        </span>
                      </td>

                      <td className="px-4 py-4 align-top">
                        <span className="block text-sm font-semibold text-slate-900">
                          {usage.borrower?.fullName ?? '—'}
                        </span>
                        {usage.borrower && (
                          <span className="block text-xs text-slate-500">
                            {usage.borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                            {usage.borrower.course && <> · {usage.borrower.course}</>}
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-4 align-top">
                        <span className="font-mono text-sm font-semibold text-slate-700 tnum">
                          {usage.borrower?.studentId ?? '—'}
                        </span>
                      </td>

                      <td className="px-4 py-4 align-top">
                        <span className="text-sm text-slate-800">{usage.processedByName ?? '—'}</span>
                      </td>

                      <td className="whitespace-nowrap py-4 pl-4 pr-5 align-top tnum">
                        <span className="block text-sm text-slate-800">{fmtDate(usage.timestamp)}</span>
                        <span className="block text-[11px] text-slate-400">{fmtTime(usage.timestamp)}</span>
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          currentPage={page}
          totalItems={usages.data?.total ?? 0}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
          pageSizeOptions={[10, 25, 50, 100]}
        />
      </div>
    </div>
  );
}
