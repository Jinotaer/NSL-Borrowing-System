import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Check, MoreVertical, Pencil, ChevronDown, ChevronUp } from 'lucide-react';
import type { SortField, SortOrder } from './types';

interface UsersTableProps {
  rows: any[];
  sortField: SortField;
  sortOrder: SortOrder;
  onSort: (field: SortField) => void;
  currentUserId?: string;
  onToggle: (id: string, active: boolean) => void;
  onEdit: (user: any) => void;
}

export function UsersTable({ rows, sortField, sortOrder, onSort, currentUserId, onToggle, onEdit }: UsersTableProps) {
  // Open menu anchor: rendered through a portal on document.body (position:
  // fixed) so it floats outside the table's scroll container instead of being
  // clipped by it. Closes on scroll, resize, Escape, or outside click.
  const [menu, setMenu] = useState<{ id: string; top: number; bottom: number; left: number; right: number } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const menuRow = menu ? rows.find((r: any) => r.id === menu.id) : undefined;
  const MENU_WIDTH = 192;
  const menuStyle = menu
    ? (() => {
        const left = Math.max(8, Math.min(menu.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
        const fitsBelow = menu.bottom + 8 + 140 <= window.innerHeight;
        return fitsBelow
          ? { left, top: menu.bottom + 4 }
          : { left, top: Math.max(8, menu.top - 4), transform: 'translateY(-100%)' };
      })()
    : undefined;

  const sortIcon = (field: SortField) => {
    if (sortField !== field) return <ChevronDown className="h-3.5 w-3.5 opacity-30" />;
    return sortOrder === 'asc'
      ? <ChevronUp className="h-3.5 w-3.5 text-blue-600" />
      : <ChevronDown className="h-3.5 w-3.5 text-blue-600" />;
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/50 text-left select-none">
            {/* NAME Column - First Column */}
            <th
              scope="col"
              onClick={() => onSort('name')}
              className="py-4.5 pl-6 pr-4 text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer hover:text-slate-800 transition-colors"
            >
              <div className="flex items-center gap-1.5">
                <span>Name</span>
                {sortIcon('name')}
              </div>
            </th>

            {/* EMAIL Column */}
            <th
              scope="col"
              onClick={() => onSort('email')}
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer hover:text-slate-800 transition-colors"
            >
              <div className="flex items-center gap-1.5">
                <span>Email</span>
                {sortIcon('email')}
              </div>
            </th>

            {/* USERNAME Column */}
            <th
              scope="col"
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              <span>Username</span>
            </th>

            {/* ROLE Column */}
            <th
              scope="col"
              onClick={() => onSort('role')}
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer hover:text-slate-800 transition-colors"
            >
              <div className="flex items-center gap-1.5">
                <span>Role</span>
                {sortIcon('role')}
              </div>
            </th>

            {/* STATUS Column */}
            <th
              scope="col"
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              <span>Status</span>
            </th>

            {/* LAST LOGIN Column */}
            <th
              scope="col"
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              <span>Last login</span>
            </th>

            {/* Actions Column */}
            <th scope="col" className="w-16 py-4.5 pr-6 pl-2 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100">
          {rows.map((u: any) => {
            const isMenuOpen = menu?.id === u.id;

            return (
              <tr
                key={u.id}
                className="group transition-colors duration-150 hover:bg-slate-50/70"
              >
                {/* Name */}
                <td className="py-4.5 pl-6 pr-4">
                  <span className="font-semibold text-sm text-slate-900 block truncate">
                    {u.fullName}
                  </span>
                </td>

                {/* Email */}
                <td className="py-4.5 px-4">
                  <span className="text-sm text-slate-800 block truncate">
                    {u.email ?? '—'}
                  </span>
                </td>

                {/* Username - identifier chip, mirrors equipment code */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  <span className="inline-flex items-center">
                    <span className="rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] sm:text-xs font-semibold text-slate-800 tnum">
                      {u.username}
                    </span>
                  </span>
                </td>

                {/* Role */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  <span className="text-sm font-medium text-slate-800">
                    {u.role === 'ADMIN' ? 'Admin' : 'Staff'}
                  </span>
                </td>

                {/* Status with dot + color */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  {u.active ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 py-1.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200/60">
                      <span
                        className="h-2 w-2 rounded-full bg-emerald-500"
                        aria-hidden="true"
                      />
                      <span>Active</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3.5 py-1.5 text-[11px] font-semibold text-slate-500 border border-slate-200">
                      <span
                        className="h-2 w-2 rounded-full bg-slate-400"
                        aria-hidden="true"
                      />
                      <span>Disabled</span>
                    </span>
                  )}
                </td>

                {/* Last login */}
                <td className="py-4.5 px-4 whitespace-nowrap text-xs text-slate-500 tnum">
                  {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                </td>

                {/* Action: More Options button — the menu itself is portaled to
                    document.body below so it floats outside the table */}
                <td className="py-4.5 pr-6 pl-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          const r = ev.currentTarget.getBoundingClientRect();
                          setMenu(isMenuOpen ? null : { id: u.id, top: r.top, bottom: r.bottom, left: r.left, right: r.right });
                        }}
                        className={`p-2 rounded-xl transition-colors ${
                          isMenuOpen
                            ? 'bg-slate-100 text-slate-900'
                            : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                        }`}
                        title="More options"
                        aria-label={`More options for ${u.fullName}`}
                        aria-expanded={isMenuOpen}
                        aria-haspopup="menu"
                      >
                        <MoreVertical className="h-4.5 w-4.5" />
                      </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Portaled row menu: fixed to the viewport, outside the table's scroll
          container, so it is never clipped. Right-aligned to the row button,
          flips above when there is no room below. */}
      {menu && menuRow && menuStyle && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} aria-hidden="true" />
          <div
            className="fixed z-50 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
            style={menuStyle}
            role="menu"
            aria-label={`Options for ${menuRow.fullName}`}
          >
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onEdit(menuRow);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors text-left"
              role="menuitem"
            >
              <Pencil className="h-4 w-4 text-slate-400" />
              <span>Edit details</span>
            </button>
            {menuRow.id !== currentUserId ? (
              <button
                type="button"
                onClick={() => {
                  setMenu(null);
                  onToggle(menuRow.id, !menuRow.active);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors text-left ${
                  menuRow.active
                    ? 'text-red-600 hover:bg-red-50 hover:text-red-700'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
                role="menuitem"
              >
                {menuRow.active ? (
                  <Ban className="h-4 w-4 text-red-500" />
                ) : (
                  <Check className="h-4 w-4 text-slate-400" />
                )}
                <span>{menuRow.active ? 'Disable account' : 'Enable account'}</span>
              </button>
            ) : (
              <div
                title="You cannot disable your own account"
                aria-disabled="true"
                className="flex w-full cursor-not-allowed items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300"
              >
                <Ban className="h-4 w-4 text-slate-300" />
                <span>Disable account</span>
              </div>
            )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
