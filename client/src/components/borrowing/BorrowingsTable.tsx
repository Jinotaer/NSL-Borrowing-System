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
// amber partial/pending, green completed, red failed, grey retired/cancelled.
const TXN_STATUS: Record<string, { label: string; wrap: string; dot: string }> = {
  ACTIVE: { label: 'Borrowed', wrap: 'bg-amber-50 text-amber-900 border-amber-200/80', dot: 'bg-amber-500' },
  OVERDUE: { label: 'Overdue', wrap: 'bg-red-50 text-red-700 border-red-200/60', dot: 'bg-red-500' },
  PARTIALLY_RETURNED: { label: 'Partly returned', wrap: 'bg-orange-50 text-orange-800 border-orange-200/60', dot: 'bg-orange-500' },
  COMPLETED: { label: 'Returned', wrap: 'bg-blue-50 text-blue-700 border-blue-200/60', dot: 'bg-blue-500' },
  CANCELLED: { label: 'Cancelled', wrap: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
};

const UNKNOWN_STATUS = { wrap: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' };

/**
 * The server stores only ACTIVE / PARTIALLY_RETURNED / COMPLETED / CANCELLED;
 * "overdue" is derived from the return date, never persisted. So the pill is
 * derived the same way, otherwise every row on the Overdue tab would still
 * claim to be Active.
 */
function StatusPill({ status, late }: { status: string; late: boolean }) {
  const outstanding = status === 'ACTIVE' || status === 'PARTIALLY_RETURNED';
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

/** Return window as the reader needs it: the date, plus how close it is. */
function dueInfo(t: BorrowingTransaction) {
  const due = new Date(t.expectedReturnAt);
  const date = due.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  if (t.status === 'COMPLETED' || t.status === 'CANCELLED') {
    return { date, relative: 'Settled', late: false };
  }
  const days = Math.round((midnight(due) - midnight(new Date())) / 86_400_000);
  if (days < 0) {
    const n = Math.abs(days);
    return { date, relative: `${n} ${n === 1 ? 'day' : 'days'} late`, late: true };
  }
  if (days === 0) return { date, relative: 'Due today', late: false };
  if (days === 1) return { date, relative: 'Due tomorrow', late: false };
  return { date, relative: `Due in ${days} days`, late: false };
}

export function unitCount(t: BorrowingTransaction) {
  return t.items.reduce((n, i) => n + i.quantity, 0);
}

// Active borrowings, in the same visual language as the Users list: mono/tnum
// identifier chip, uppercase micro-headers, row hover, sortable columns reachable
// by keyboard, and a single labelled action per row rather than a menu of one.
export function BorrowingsTable({ rows, sortField, sortOrder, onSort, onOpen }: BorrowingsTableProps) {
  const sortIcon = (field: BorrowSortField) => {
    if (sortField !== field) return <ChevronDown className="h-3.5 w-3.5 opacity-30" aria-hidden />;
    return sortOrder === 'asc'
      ? <ChevronUp className="h-3.5 w-3.5 text-blue-600" aria-hidden />
      : <ChevronDown className="h-3.5 w-3.5 text-blue-600" aria-hidden />;
  };

  // aria-sort tells a screen reader which column is sorted; the button inside the
  // header is what makes that column reachable and operable without a mouse.
  const ariaSort = (field: BorrowSortField) =>
    sortField !== field ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending';

  const sortButton = (field: BorrowSortField, label: string) => (
    <button
      type="button"
      onClick={() => onSort(field)}
      className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-800"
    >
      <span>{label}</span>
      {sortIcon(field)}
    </button>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] border-collapse text-left">
        <thead>
          <tr className="select-none border-b border-slate-100 bg-slate-50/50 text-left">
            <th scope="col" aria-sort={ariaSort('borrower')} className="py-4.5 pl-6 pr-4">
              {sortButton('borrower', 'Borrower')}
            </th>

            <th scope="col" aria-sort={ariaSort('idNumber')} className="px-4 py-4.5">
              {sortButton('idNumber', 'ID number')}
            </th>

            <th scope="col" aria-sort={ariaSort('college')} className="px-4 py-4.5">
              {sortButton('college', 'College')}
            </th>

            <th scope="col" aria-sort={ariaSort('transaction')} className="px-4 py-4.5">
              {sortButton('transaction', 'Transaction')}
            </th>

            <th scope="col" aria-sort={ariaSort('units')} className="px-4 py-4.5">
              {sortButton('units', 'Items')}
            </th>

            <th scope="col" aria-sort={ariaSort('due')} className="px-4 py-4.5">
              {sortButton('due', 'Expected return')}
            </th>

            <th scope="col" className="px-4 py-4.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Status</span>
            </th>

            <th scope="col" className="w-16 py-4.5 pl-2 pr-6 text-right">
              <span className="sr-only">Open transaction</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100">
          {rows.map((t) => {
            const units = unitCount(t);
            const due = dueInfo(t);
            const shortId = t.transactionId.slice(0, 8).toUpperCase();
            // A settled row is history: the chevron opens the receipt, it never
            // leads back into the return flow.
            const settled = t.status === 'COMPLETED' || t.status === 'CANCELLED';

            return (
              <tr key={t.transactionId} className="group transition-colors duration-150 hover:bg-slate-50/70">
                <td className="py-4.5 pl-6 pr-4">
                  <span className="block truncate text-sm font-semibold text-slate-900">
                    {t.borrower.fullName}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {t.borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                    {t.borrower.course && <> · {t.borrower.course}</>}
                    {t.borrower.yearLevel && <> ({t.borrower.yearLevel})</>}
                  </span>
                </td>

                <td className="whitespace-nowrap px-4 py-4.5">
                  <span className="font-mono text-xs font-semibold text-slate-800 tnum">
                    {t.borrower.studentId}
                  </span>
                </td>

                <td className="px-4 py-4.5">
                  <span className="block max-w-[200px] truncate text-xs text-slate-700" title={t.borrower.college}>
                    {t.borrower.college || '—'}
                  </span>
                </td>

                <td className="whitespace-nowrap px-4 py-4.5">
                  <span
                    title={t.transactionId}
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-800 tnum sm:text-xs"
                  >
                    {shortId}
                  </span>
                </td>

                <td className="px-4 py-4.5">
                  <span
                    className="block max-w-[200px] truncate text-sm font-medium text-slate-800"
                    title={t.items.map((i) => `${i.code}: ${i.name}`).join(', ')}
                  >
                    {t.items[0]?.name || `${units} ${units === 1 ? 'item' : 'items'}`}
                  </span>
                  {t.items[0] && (
                    <span className="mt-0.5 block font-mono text-[11px] text-slate-500 tnum">
                      {t.items[0].code}
                      {units > 1 && <span className="font-sans text-slate-400"> (+{units - 1} more)</span>}
                    </span>
                  )}
                </td>

                <td className="whitespace-nowrap px-4 py-4.5">
                  <span className={`block text-sm tnum ${due.late ? 'font-semibold text-red-700' : 'text-slate-800'}`}>
                    {due.date}
                  </span>
                  <span className={`block text-xs ${due.late ? 'font-medium text-red-700' : 'text-slate-500'}`}>
                    {due.relative}
                  </span>
                </td>

                <td className="whitespace-nowrap px-4 py-4.5">
                  <StatusPill status={t.status} late={due.late} />
                </td>

                <td className="whitespace-nowrap py-4.5 pl-2 pr-6 text-right">
                  <button
                    type="button"
                    onClick={() => onOpen(t.transactionId)}
                    title={settled ? 'View transaction' : 'Open transaction'}
                    aria-label={`${settled ? 'View' : 'Open'} transaction ${shortId}`}
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ChevronRight className="h-4.5 w-4.5" aria-hidden />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}