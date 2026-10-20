import { Search, X, RotateCcw } from 'lucide-react';
import type { BorrowScope } from './types';

interface BorrowingsToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  scope: BorrowScope;
  onScopeChange: (v: BorrowScope) => void;
  overdueCount: number;
  filtered: boolean;
  onReset: () => void;
}

const SCOPES: { value: BorrowScope; label: string; dot?: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Borrowed', dot: 'bg-amber-500' },
  { value: 'OVERDUE', label: 'Overdue', dot: 'bg-red-500' },
  { value: 'RETURNED', label: 'Returned', dot: 'bg-blue-500' },
];

export function BorrowingsToolbar({
  search, onSearchChange, scope, onScopeChange, overdueCount, filtered, onReset,
}: BorrowingsToolbarProps) {
  return (
    <div className="space-y-4 p-5 pb-0">
      <h2 className="text-lg font-bold text-slate-900">Borrowing List</h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input
              type="text"
              aria-label="Search borrowings"
              placeholder="Search guest, ID, room..."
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
          className="inline-flex items-center gap-1 rounded-xl border border-neutral-200/80 bg-neutral-50 p-1"
          role="radiogroup"
          aria-label="Filter borrowings by status"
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
                {s.value === 'OVERDUE' && overdueCount > 0 && (
                  <span className="tnum font-bold text-red-700">{overdueCount}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}