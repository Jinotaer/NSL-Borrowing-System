import { useState, useRef, useEffect } from 'react';
import { Search, X, RotateCcw, Filter, Check } from 'lucide-react';
import type { RoleFilter, StatusFilter } from './types';

interface UsersToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  roleFilter: RoleFilter;
  onRoleFilterChange: (v: RoleFilter) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (v: StatusFilter) => void;
  activeFiltersCount: number;
  onReset: () => void;
}

export function UsersToolbar({
  search,
  onSearchChange,
  roleFilter,
  onRoleFilterChange,
  statusFilter,
  onStatusFilterChange,
  activeFiltersCount,
  onReset,
}: UsersToolbarProps) {
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const roleMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!roleMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (roleMenuRef.current && !roleMenuRef.current.contains(e.target as Node)) {
        setRoleMenuOpen(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, [roleMenuOpen]);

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
              aria-label="Search users"
              placeholder="Search users by name, email, or ID number…"
              value={search}
              onChange={(e) => {
                onSearchChange(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-8 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E]"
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

        {/* Right side: status filter + role filter dropdown */}
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
          {/* Active / Disabled segmented toggle */}
          <div
            className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200/80"
            role="radiogroup"
            aria-label="Filter users by status"
          >
            <button
              type="button"
              role="radio"
              aria-checked={statusFilter === 'PENDING'}
              onClick={() => {
                onStatusFilterChange('PENDING');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === 'PENDING'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
              <span>Pending</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={statusFilter === 'ACTIVE'}
              onClick={() => {
                onStatusFilterChange('ACTIVE');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === 'ACTIVE'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>Active</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={statusFilter === 'DISABLED'}
              onClick={() => {
                onStatusFilterChange('DISABLED');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === 'DISABLED'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
              <span>Disabled</span>
            </button>
          </div>

          {/* Role filter dropdown */}
          <div className="relative inline-block" ref={roleMenuOpen ? roleMenuRef : null}>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                setRoleMenuOpen((v) => !v);
              }}
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                roleMenuOpen || roleFilter
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
              title="Filter by role"
              aria-label="Filter by role"
              aria-expanded={roleMenuOpen}
              aria-haspopup="menu"
            >
              <Filter className="h-4 w-4" />
              {roleFilter && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white tnum" aria-hidden="true">
                  1
                </span>
              )}
            </button>

            {roleMenuOpen && (
              <div
                className="absolute right-0 z-30 mt-1 max-h-72 w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5"
                role="menu"
                aria-label="Filter by role"
              >
                <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Role
                </p>
                {(
                  [
                    { value: '' as RoleFilter, label: 'All roles' },
                    { value: 'ADMIN' as RoleFilter, label: 'Admin' },
                    { value: 'STAFF' as RoleFilter, label: 'Laboratory Staff' },
                  ]
                ).map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={roleFilter === opt.value}
                    onClick={() => {
                      onRoleFilterChange(opt.value);
                      setRoleMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      roleFilter === opt.value
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {roleFilter === opt.value && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}