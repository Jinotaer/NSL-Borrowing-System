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

const SCOPES: { value: BorrowScope; label: string; dot: string }[] = [
  { value: 'ACTIVE', label: 'Borrow', dot: 'bg-amber-500' },
  { value: 'OVERDUE', label: 'Overdue', dot: 'bg-red-500' },
  { value: 'RETURNED', label: 'Return', dot: 'bg-blue-500' },
];

// Same shape as UsersToolbar: search and Reset on the left, the segmented scope
// switch on the right. Overdue carries a count so a staff member can see the size
// of the problem without switching tabs.
export function BorrowingsToolbar({
  search, onSearchChange, scope, onScopeChange, overdueCount, filtered, onReset,
}: BorrowingsToolbarProps) {
  return (
    <div className="border-b border-neutral-100 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input
              type="text"
              aria-label="Search borrowings"
              placeholder="Search borrower, ID, item code or transaction…"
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
          className="inline-flex items-center rounded-xl border border-neutral-200/80 bg-neutral-100 p-1"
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
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active ? 'bg-white text-neutral-900' : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />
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