import { ChevronDown, ChevronUp, ChevronRight } from 'lucide-react';
import type { BorrowSortField, BorrowSortOrder } from './types';
import type { BorrowingTransaction } from '../../types';

interface BorrowingsTableProps {
  rows: BorrowingTransaction[];
  sortField: BorrowSortField;
  sortOrder: BorrowSortOrder;
  onSort: (field: BorrowSortField) => void;
  onOpen: (transactionId: string) => void;
}

// Dot plus word, never colour alone, and always the plain-language status rather
// than the enum the API returns. Tones follow DESIGN.md: blue borrowed/active,
// amber pending, red overdue, grey cancelled.
const TXN_STATUS: Record<string, { label: string; wrap: string; dot: string }> = {
  ACTIVE: { label: 'Borrowed', wrap: 'bg-amber-50 text-amber-900 border-amber-200/80', dot: 'bg-amber-500' },
  OVERDUE: { label: 'Overdue', wrap: 'bg-red-50 text-red-700 border-red-200/60', dot: 'bg-red-500' },
  COMPLETED: { label: 'Returned', wrap: 'bg-blue-50 text-blue-700 border-blue-200/60', dot: 'bg-blue-500' },
  CANCELLED: { label: 'Cancelled', wrap: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
};

const UNKNOWN_STATUS = { wrap: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' };

/**
 * The server stores only ACTIVE / COMPLETED / CANCELLED for an item; "overdue"
 * is derived from the return date, never persisted. So the pill is derived the
 * same way, otherwise every row on the Overdue tab would still claim to be
 * Active.
 */
function StatusPill({ status, late }: { status: string; late: boolean }) {
  const outstanding = status === 'ACTIVE';
  const key = late && outstanding ? 'OVERDUE' : status;
  const known = TXN_STATUS[key];
  // An unmapped status still shows its own word, so nothing renders blank if the
  // API grows a value before this table does.
  const s = known ?? { ...UNKNOWN_STATUS, label: status };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold ${s.wrap}`}>
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />
      <span>{s.label}</span>
    </span>
  );
}

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });

/** Return window as the reader needs it: the date, plus how close it is. */
function dueInfo(t: BorrowingTransaction) {
  const due = new Date(t.expectedReturnAt);
  if (t.status === 'COMPLETED' || t.status === 'CANCELLED') {
    return { late: false };
  }
  const days = Math.round((midnight(due) - midnight(new Date())) / 86_400_000);
  return { late: days < 0 };
}

export function BorrowingsTable({ rows, sortField, sortOrder, onSort, onOpen }: BorrowingsTableProps) {
  const sortIcon = (field: BorrowSortField) => {
    if (sortField !== field) return <ChevronDown className="h-3.5 w-3.5 opacity-30" aria-hidden />;
    return sortOrder === 'asc'
      ? <ChevronUp className="h-3.5 w-3.5 text-blue-600" aria-hidden />
      : <ChevronDown className="h-3.5 w-3.5 text-blue-600" aria-hidden />;
  };

  const ariaSort = (field: BorrowSortField) =>
    sortField !== field ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending';

  const sortButton = (field: BorrowSortField, label: string) => (
    <button
      type="button"
      onClick={() => onSort(field)}
      className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 transition-colors hover:text-slate-700"
    >
      <span>{label}</span>
      {sortIcon(field)}
    </button>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] border-collapse text-left">
        <thead>
          <tr className="select-none border-b border-slate-100">
            <th scope="col" aria-sort={ariaSort('transaction')} className="py-4 pl-5 pr-4">
              {sortButton('transaction', 'Transaction ID')}
            </th>

            <th scope="col" aria-sort={ariaSort('borrower')} className="px-4 py-4">
              {sortButton('borrower', 'Borrower Name')}
            </th>

            <th scope="col" aria-sort={ariaSort('idNumber')} className="px-4 py-4">
              {sortButton('idNumber', 'ID Number')}
            </th>

            <th scope="col" aria-sort={ariaSort('item')} className="px-4 py-4">
              {sortButton('item', 'Items')}
            </th>

            <th scope="col" aria-sort={ariaSort('due')} className="px-4 py-4">
              {sortButton('due', 'Borrow & Due Date')}
            </th>

            <th scope="col" className="px-4 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <span>Status</span>
            </th>

            <th scope="col" className="w-12 py-4 pl-2 pr-5 text-right">
              <span className="sr-only">Open transaction</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100">
          {rows.map((t) => {
            const due = dueInfo(t);
            const settled = t.status === 'COMPLETED' || t.status === 'CANCELLED';
            const item = t.item;

            return (
              <tr
                key={t.transactionId}
                className="group cursor-pointer transition-colors duration-150 hover:bg-slate-50/70"
                onClick={() => onOpen(t.transactionId)}
              >
                <td className="py-4 pl-5 pr-4">
                  <span className="block font-mono text-sm font-semibold text-slate-800 tnum">
                    {t.transactionId}
                  </span>
                </td>

                <td className="px-4 py-4">
                  <span className="block text-sm font-semibold text-slate-900">
                    {t.borrower.fullName}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {t.borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                    {t.borrower.borrowerType === 'FACULTY'
                      ? t.borrower.department && <> · {t.borrower.department}</>
                      : (
                        <>
                          {t.borrower.course && <> · {t.borrower.course}</>}
                          {t.borrower.yearLevel && <> ({t.borrower.yearLevel})</>}
                        </>
                      )}
                  </span>
                </td>

                <td className="whitespace-nowrap px-4 py-4">
                  <span className="font-mono text-sm font-semibold text-slate-700 tnum">
                    {t.borrower.studentId}
                  </span>
                </td>

                <td className="px-4 py-4">
                  <span
                    className="block max-w-[200px] truncate text-sm font-medium text-slate-800"
                    title={`${item.code}: ${item.name}`}
                  >
                    {item.name}
                  </span>
                  <span className="mt-0.5 block font-mono text-[11px] text-slate-400 tnum">
                    {item.code}
                    {item.quantity > 1 && <span className="ml-1 text-slate-500">×{item.quantity}</span>}
                  </span>
                  {item.returnedQuantity > 0 && t.status === 'ACTIVE' && (
                    <span className="mt-0.5 block text-[10px] font-semibold text-blue-700">
                      {item.returnedQuantity} of {item.quantity} returned
                    </span>
                  )}
                </td>

                <td className="whitespace-nowrap px-4 py-4 tnum">
                  <div className="flex items-center gap-1.5">
                    <div>
                      <span className="block text-sm text-slate-800">
                        {fmtDate(t.borrowedAt)}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {fmtTime(t.borrowedAt)}
                      </span>
                    </div>
                    <span className="text-slate-300">–</span>
                    <div>
                      <span className="block text-sm text-slate-800">
                        {fmtDate(t.expectedReturnAt)}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {fmtTime(t.expectedReturnAt)}
                      </span>
                    </div>
                  </div>
                </td>

                <td className="whitespace-nowrap px-4 py-4">
                  <StatusPill status={t.status} late={due.late} />
                </td>

                <td className="whitespace-nowrap py-4 pl-2 pr-5 text-right">
                  <span
                    title={settled ? 'View transaction' : 'Open transaction'}
                    aria-label={`${settled ? 'View' : 'Open'} transaction ${t.transactionId}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors group-hover:text-slate-700"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
