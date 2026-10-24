import { CalendarDays, ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react';
import { SEMESTER_STATUS_META, SEMESTER_TERM_LABELS } from '../../lib/semester';
import { cn } from '../../lib/utils';
import type { Semester } from '../../types';
import {
  SEMESTER_STATUS_DOT,
  type SemesterSortField,
  type SemesterSortOrder,
} from './types';

interface SemestersTableProps {
  rows: Semester[];
  sortField: SemesterSortField;
  sortOrder: SemesterSortOrder;
  onSort: (field: SemesterSortField) => void;
  canEdit: (semester: Semester) => boolean;
  isAdmin: boolean;
  onEdit: (semester: Semester) => void;
  onDelete: (semester: Semester) => void;
}

const fmtDate = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const ICON_BUTTON =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lab-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40';

// Same column grammar as the borrowing list: sortable micro-caps headers, one
// pill per row for state, and row actions pinned to the right edge.
export function SemestersTable({
  rows, sortField, sortOrder, onSort, canEdit, isAdmin, onEdit, onDelete,
}: SemestersTableProps) {
  const sortIcon = (field: SemesterSortField) => {
    if (sortField !== field) return <ChevronDown className="h-3.5 w-3.5 opacity-30" aria-hidden />;
    return sortOrder === 'asc'
      ? <ChevronUp className="h-3.5 w-3.5 text-blue-600" aria-hidden />
      : <ChevronDown className="h-3.5 w-3.5 text-blue-600" aria-hidden />;
  };

  const ariaSort = (field: SemesterSortField) =>
    sortField !== field ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending';

  const sortButton = (field: SemesterSortField, label: string) => (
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
      <table className="w-full min-w-[820px] border-collapse text-left">
        <thead>
          <tr className="select-none border-b border-slate-100">
            <th scope="col" aria-sort={ariaSort('semester')} className="py-4 pl-5 pr-4">
              {sortButton('semester', 'Semester')}
            </th>

            <th scope="col" aria-sort={ariaSort('academicYear')} className="px-4 py-4">
              {sortButton('academicYear', 'Academic year')}
            </th>

            <th scope="col" aria-sort={ariaSort('start')} className="px-4 py-4">
              {sortButton('start', 'Start')}
            </th>

            <th scope="col" aria-sort={ariaSort('end')} className="px-4 py-4">
              {sortButton('end', 'End')}
            </th>

            <th scope="col" aria-sort={ariaSort('status')} className="px-4 py-4">
              {sortButton('status', 'Status')}
            </th>

            <th scope="col" className="w-24 py-4 pl-2 pr-5 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100">
          {rows.map((semester) => {
            const status = SEMESTER_STATUS_META[semester.status];
            const editable = canEdit(semester);

            return (
              <tr
                key={semester.semesterId}
                className="transition-colors duration-150 hover:bg-slate-50/70"
              >
                <td className="py-4 pl-5 pr-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                      <CalendarDays className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">
                        {semester.label}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {SEMESTER_TERM_LABELS[semester.term]}
                      </span>
                    </div>
                  </div>
                </td>

                <td className="whitespace-nowrap px-4 py-4">
                  <span className="tnum text-sm font-semibold text-slate-700">
                    {semester.academicYear}
                  </span>
                </td>

                <td className="whitespace-nowrap px-4 py-4">
                  <span className="tnum text-sm text-slate-800">{fmtDate(semester.startDate)}</span>
                </td>

                <td className="whitespace-nowrap px-4 py-4">
                  <span className="tnum text-sm text-slate-800">{fmtDate(semester.endDate)}</span>
                </td>

                <td className="whitespace-nowrap px-4 py-4">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold',
                      status.className,
                    )}
                  >
                    <span
                      className={cn('h-2 w-2 rounded-full', SEMESTER_STATUS_DOT[semester.status])}
                      aria-hidden="true"
                    />
                    <span>{status.label}</span>
                  </span>
                </td>

                <td className="whitespace-nowrap py-4 pl-2 pr-5">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onEdit(semester)}
                      disabled={!editable}
                      title={
                        editable
                          ? 'Edit semester'
                          : 'Only an administrator can edit a semester after it has started'
                      }
                      aria-label={`Edit ${semester.label}`}
                      className={cn(ICON_BUTTON, 'hover:bg-slate-100 hover:text-slate-700')}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onDelete(semester)}
                        title="Delete semester"
                        aria-label={`Delete ${semester.label}`}
                        className={cn(ICON_BUTTON, 'hover:bg-red-50 hover:text-red-600')}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
