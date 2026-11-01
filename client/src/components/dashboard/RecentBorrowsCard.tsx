import { Link } from 'react-router-dom';
import { Search, ChevronRight } from 'lucide-react';
import { EmptyState } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import type { BorrowingTransaction } from '../../types';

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

type StatusFilter = 'ALL' | 'ACTIVE' | 'OVERDUE' | 'RETURNED';

interface RecentBorrowsCardProps {
  rows: BorrowingTransaction[];
  totalItems: number;
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (value: StatusFilter) => void;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export function RecentBorrowsCard({
  rows, totalItems, search, onSearchChange, statusFilter, onStatusFilterChange,
  currentPage, pageSize, onPageChange, onPageSizeChange,
}: RecentBorrowsCardProps) {
  return (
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
              onChange={(e) => onSearchChange(e.target.value)}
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
                    onClick={() => onStatusFilterChange(tab.id)}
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
        {totalItems === 0 ? (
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
                {rows.map((t) => {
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
                          {t.borrower.borrowerType === 'FACULTY'
                            ? t.borrower.department && <> &middot; {t.borrower.department}</>
                            : (
                              <>
                                {t.borrower.course && <> &middot; {t.borrower.course}</>}
                                {t.borrower.yearLevel && <> ({t.borrower.yearLevel})</>}
                              </>
                            )}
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
                          {item.quantity > 1 ? ` · x${item.quantity}` : ''}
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

        {/* Pagination Bar matching Borrow Page */}
        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 25, 50, 100]}
        />
      </div>
  );
}
