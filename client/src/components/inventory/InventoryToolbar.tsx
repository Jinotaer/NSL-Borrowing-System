import { useState, useRef, useEffect } from 'react';
import { Search, X, RotateCcw, Filter, Check } from 'lucide-react';
import type { StatusFilter } from './types';

interface InventoryToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  category: string;
  onCategoryChange: (v: string) => void;
  categories: string[];
  statusFilter: StatusFilter;
  onStatusFilterChange: (v: StatusFilter) => void;
  activeFiltersCount: number;
  onReset: () => void;
}

export function InventoryToolbar({
  search,
  onSearchChange,
  category,
  onCategoryChange,
  categories,
  statusFilter,
  onStatusFilterChange,
  activeFiltersCount,
  onReset,
}: InventoryToolbarProps) {
  const [catMenuOpen, setCatMenuOpen] = useState(false);
  const catMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!catMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (catMenuRef.current && !catMenuRef.current.contains(e.target as Node)) {
        setCatMenuOpen(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, [catMenuOpen]);

  return (
    <div className="p-4 border-b border-slate-100">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Left side: Search input + Reset */}
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          {/* Search input with leading icon */}
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              aria-label="Search equipment"
              placeholder="Search equipment by name, code, or category…"
              value={search}
              onChange={(e) => {
                onSearchChange(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-8 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {activeFiltersCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Right side: Active / Archived segmented switch + Category filter dropdown */}
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
          {/* Active / Archived segmented toggle (No 'All status') */}
          <div
            className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200/80"
            role="radiogroup"
            aria-label="Filter equipment by status"
          >
            <button
              type="button"
              role="radio"
              aria-checked={statusFilter === 'ACTIVE'}
              onClick={() => {
                onStatusFilterChange('ACTIVE');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === 'ACTIVE'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>Active</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={statusFilter === 'ARCHIVED'}
              onClick={() => {
                onStatusFilterChange('ARCHIVED');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === 'ARCHIVED'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
              <span>Archived</span>
            </button>
          </div>

          {/* Category filter dropdown */}
          <div className="relative inline-block" ref={catMenuOpen ? catMenuRef : null}>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                setCatMenuOpen((v) => !v);
              }}
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                catMenuOpen || category
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
              title="Filter by category"
              aria-label="Filter by category"
              aria-expanded={catMenuOpen}
              aria-haspopup="menu"
            >
              <Filter className="h-4 w-4" />
              {category && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white tnum" aria-hidden="true">
                  1
                </span>
              )}
            </button>

            {catMenuOpen && (
              <div
                className="absolute right-0 z-30 mt-1 max-h-72 w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                role="menu"
                aria-label="Filter by category"
              >
                <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Category
                </p>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={!category}
                  onClick={() => {
                    onCategoryChange('');
                    setCatMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    !category
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">All categories</span>
                  {!category && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
                {categories.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-slate-400">No categories yet.</p>
                ) : (
                  categories.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="menuitemradio"
                      aria-checked={category === c}
                      onClick={() => {
                        onCategoryChange(category === c ? '' : c);
                        setCatMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        category === c
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{c}</span>
                      {category === c && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
