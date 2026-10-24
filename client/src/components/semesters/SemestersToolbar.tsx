import { RotateCcw, Search, X } from 'lucide-react';
import { SEMESTER_STATUS_DOT, type SemesterScope } from './types';

interface SemestersToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  scope: SemesterScope;
  onScopeChange: (v: SemesterScope) => void;
  filtered: boolean;
  onReset: () => void;
}

const SCOPES: { value: SemesterScope; label: string; dot?: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active', dot: SEMESTER_STATUS_DOT.ACTIVE },
  { value: 'UPCOMING', label: 'Upcoming', dot: SEMESTER_STATUS_DOT.UPCOMING },
  { value: 'CLOSED', label: 'Closed', dot: SEMESTER_STATUS_DOT.CLOSED },
];

// Mirrors the borrowing list toolbar so both full-width lists read as one system.
export function SemestersToolbar({
  search, onSearchChange, scope, onScopeChange, filtered, onReset,
}: SemestersToolbarProps) {
  return (
    <div className="space-y-4 p-5 pb-0">
      <h2 className="text-lg font-bold text-slate-900">Semester List</h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input
              type="text"
              aria-label="Search semesters"
              placeholder="Search term, academic year, ID…"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              autoComplete="off"
              className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 pl-10 pr-8 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-neutral-500 hover:text-neutral-900"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>

          {filtered && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 transition-colors hover:text-neutral-900"
            >
              <RotateCcw className="h-3 w-3" aria-hidden />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200/80 bg-neutral-50 p-1"
          role="radiogroup"
          aria-label="Filter semesters by status"
        >
          {SCOPES.map((s) => {
            const active = scope === s.value;
            return (
              <button
                key={s.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onScopeChange(s.value)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 ${
                  active
                    ? 'bg-white text-neutral-900 shadow-sm'
                    : 'text-neutral-500 hover:text-neutral-800'
                }`}
              >
                {s.dot && <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
