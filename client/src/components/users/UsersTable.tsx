import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Check, MoreVertical, Pencil, KeyRound, ChevronDown, ChevronUp, UserCheck } from 'lucide-react';
import type { SortField, SortOrder } from './types';

interface UsersTableProps {
  rows: any[];
  sortField: SortField;
  sortOrder: SortOrder;
  onSort: (field: SortField) => void;
  currentUserId?: string;
  onToggle: (id: string, active: boolean) => void;
  onApprove: (user: any) => void;
  onEdit: (user: any) => void;
  onResetPassword: (user: any) => void;
}

export function UsersTable({ rows, sortField, sortOrder, onSort, currentUserId, onToggle, onApprove, onEdit, onResetPassword }: UsersTableProps) {
  // Open menu anchor: rendered through a portal on document.body (position:
  // fixed) so it floats outside the table's scroll container instead of being
  // clipped by it. Closes on scroll, resize, Escape, or outside click.
  const [menu, setMenu] = useState<{ id: string; top: number; bottom: number; left: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Scroll and resize dismissal must not move focus: the trigger may have
  // scrolled away. Escape and item activation return to the trigger.
  const dismiss = () => setMenu(null);
  const close = () => {
    setMenu(null);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!menu) return;
    const onDismiss = () => dismiss();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('keydown', onKey);
    // Focus moves into the popover on open, so Tab continues from the menu
    // rather than jumping to the end of the document behind it.
    popoverRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const menuRow = menu ? rows.find((r: any) => r.id === menu.id) : undefined;
  const MENU_WIDTH = 192;
  const menuStyle = menu
    ? (() => {
        const left = Math.max(8, Math.min(menu.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
        const fitsBelow = menu.bottom + 8 + 200 <= window.innerHeight;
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

  // aria-sort is what tells a screen reader which column is sorted; the button
  // inside each sortable header is what makes the sort reachable by keyboard.
  const ariaSort = (field: SortField) =>
    sortField !== field ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending';

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/50 text-left select-none">
            {/* NAME Column - First Column */}
            <th scope="col" aria-sort={ariaSort('name')} className="py-4.5 pl-6 pr-4">
              <button
                type="button"
                onClick={() => onSort('name')}
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-800"
              >
                <span>Name</span>
                {sortIcon('name')}
              </button>
            </th>

            {/* EMAIL Column */}
            <th scope="col" aria-sort={ariaSort('email')} className="py-4.5 px-4">
              <button
                type="button"
                onClick={() => onSort('email')}
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-800"
              >
                <span>Email</span>
                {sortIcon('email')}
              </button>
            </th>

            {/* ID NUMBER Column */}
            <th
              scope="col"
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              <span>ID number</span>
            </th>

            {/* ROLE Column */}
            <th scope="col" aria-sort={ariaSort('role')} className="py-4.5 px-4">
              <button
                type="button"
                onClick={() => onSort('role')}
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-800"
              >
                <span>Role</span>
                {sortIcon('role')}
              </button>
            </th>

            {/* POSITION Column */}
            <th
              scope="col"
              className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              <span>Position</span>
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

                {/* ID number - identifier chip, mirrors equipment code */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  <span className="inline-flex items-center">
                    <span className="rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] sm:text-xs font-semibold text-slate-800 tnum">
                      {u.idNumber}
                    </span>
                  </span>
                </td>

                {/* Role */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  <span className="text-sm font-medium text-slate-800">
                    {u.role === 'ADMIN' ? 'Admin' : 'Staff'}
                  </span>
                </td>

                {/* Position */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  <span className="text-sm text-slate-800">
                    {u.position ?? '—'}
                  </span>
                </td>

                {/* Status with dot + color */}
                <td className="py-4.5 px-4 whitespace-nowrap">
                  {u.approvalPending ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3.5 py-1.5 text-[11px] font-semibold text-amber-800 border border-amber-200/60">
                      <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                      <span>Pending approval</span>
                    </span>
                  ) : u.active ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 py-1.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200/60">
                      <span
                        className="h-2 w-2 rounded-full bg-emerald-500"
                        aria-hidden="true"
                      />
                      <span>Active</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3.5 py-1.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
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
                      ref={triggerRef}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        const r = ev.currentTarget.getBoundingClientRect();
                        setMenu(isMenuOpen ? null : { id: u.id, top: r.top, bottom: r.bottom, left: r.left, right: r.right });
                      }}
                      className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                        isMenuOpen
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                      }`}
                      title="More options"
                      aria-label={`More options for ${u.fullName}`}
                      aria-expanded={isMenuOpen}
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
          <div className="fixed inset-0 z-40" onClick={dismiss} aria-hidden="true" />
          {/* Plain buttons in a named group, not role="menu": the APG menu
              pattern promises arrow-key navigation and a roving tabindex,
              which this small popover does not implement. */}
          <div
            ref={popoverRef}
            className="fixed z-50 w-48 rounded-xl border border-slate-200 bg-white p-1.5"
            style={menuStyle}
            role="group"
            aria-label={`Options for ${menuRow.fullName}`}
          >
            <button
              type="button"
              onClick={() => {
                close();
                onEdit(menuRow);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors text-left"
            >
              <Pencil className="h-4 w-4 text-slate-400" />
              <span>Edit details</span>
            </button>
            {menuRow.approvalPending && (
              <button
                type="button"
                onClick={() => {
                  close();
                  onApprove(menuRow);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-amber-700 hover:bg-amber-50 transition-colors text-left"
              >
                <UserCheck className="h-4 w-4 text-amber-600" />
                <span>Approve account</span>
              </button>
            )}
            {menuRow.id !== currentUserId && (
              <button
                type="button"
                onClick={() => {
                  close();
                  onResetPassword(menuRow);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors text-left"
              >
                <KeyRound className="h-4 w-4 text-slate-400" />
                <span>Reset password</span>
              </button>
            )}
            {menuRow.id !== currentUserId && !menuRow.approvalPending ? (
              <button
                type="button"
                onClick={() => {
                  close();
                  onToggle(menuRow.id, !menuRow.active);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors text-left ${
                  menuRow.active
                    ? 'text-red-600 hover:bg-red-50 hover:text-red-700'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {menuRow.active ? (
                  <Ban className="h-4 w-4 text-red-500" />
                ) : (
                  <Check className="h-4 w-4 text-slate-400" />
                )}
                <span>{menuRow.active ? 'Disable account' : 'Enable account'}</span>
              </button>
            ) : (
              // Focusable and aria-disabled rather than `disabled`, so the
              // reason stays reachable by keyboard. The reason is on screen,
              // not in a title attribute.
              <button
                type="button"
                aria-disabled="true"
                onClick={(e) => e.preventDefault()}
                className="flex w-full cursor-not-allowed items-start gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-600"
              >
                <Ban className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                <span>
                  Disable account
                  <span className="mt-0.5 block text-xs font-normal text-slate-500">
                    Your own account
                  </span>
                </span>
              </button>
            )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
