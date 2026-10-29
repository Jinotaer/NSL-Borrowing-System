import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Printer, Plus, Pencil, MoreVertical, ChevronDown, ChevronUp, BadgeCheck, SlidersHorizontal } from 'lucide-react';
import { REGISTRY_META, statusCount, statusTitle, type RegistryKind, type SortField, type SortOrder } from './types';
import { StatusPill } from './StatusPill';
import type { InventoryItem } from '../../types';

interface Props {
  rows: InventoryItem[];
  /** The registry on screen; apparatus are categorised, not serialised. */
  kind: RegistryKind;
  sortField: SortField;
  sortOrder: SortOrder;
  onSort: (field: SortField) => void;
  onPrint: (items: InventoryItem[]) => void;
  selectedCodes: Set<string>;
  onToggleRow: (code: string) => void;
  onToggleAll: () => void;
  onAddItems: (row: InventoryItem) => void;
  onEdit: (row: InventoryItem) => void;
  onEditDetails: (row: InventoryItem) => void;
  onVerify: (row: InventoryItem) => void;
}

// The combined inventory table: one row per equipment item or apparatus group,
// with quantities shown only for counted stock and the registry badge kept explicit.
export function InventoryItemsTable({
  rows, kind, sortField, sortOrder, onSort, onPrint, selectedCodes,
  onToggleRow, onToggleAll, onAddItems, onEdit, onEditDetails, onVerify,
}: Props) {
  const isApparatus = kind === 'APPARATUS';
  const allSelected = rows.length > 0 && rows.every((row) => selectedCodes.has(row.code));
  const someSelected = rows.some((row) => selectedCodes.has(row.code));
  const [menu, setMenu] = useState<{
    key: string;
    top: number;
    bottom: number;
    left: number;
    right: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Escape hands focus back to the trigger that opened the menu, so a keyboard
  // user is never stranded on a detached element. Scroll and resize close it
  // silently instead: stealing focus back mid-scroll would be worse than the
  // menu closing.
  const closeMenu = (returnFocus = false) => {
    setMenu(null);
    if (returnFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>('button')?.focus();
    const onDismiss = () => closeMenu();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu(true);
      }
    };
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const menuRow = menu ? rows.find((r) => `${r.itemKind}:${r.itemId}:${r.unitId}` === menu.key) : undefined;
  const MENU_WIDTH = 220;
  const menuStyle = menu
    ? (() => {
        const left = Math.max(8, Math.min(menu.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
        const fitsBelow = menu.bottom + 8 + 180 <= window.innerHeight;
        return fitsBelow
          ? { left, top: menu.bottom + 4 }
          : { left, top: Math.max(8, menu.top - 4), transform: 'translateY(-100%)' };
      })()
    : undefined;

  function SortIcon({ active }: { active: boolean }) {
    if (!active) return <ChevronDown className="h-3.5 w-3.5 opacity-30" aria-hidden />;
    return sortOrder === 'asc' ? (
      <ChevronUp className="h-3.5 w-3.5 text-lab-700" aria-hidden />
    ) : (
      <ChevronDown className="h-3.5 w-3.5 text-lab-700" aria-hidden />
    );
  }

  // The header cell carries `aria-sort`; the button inside it is what actually
  // takes focus, so the control is reachable and operable without a mouse.
  function SortHeader({ field, label, className }: { field: SortField; label: string; className: string }) {
    const active = sortField === field;
    return (
      <th
        scope="col"
        aria-sort={active ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
        className="text-left"
      >
        <button
          type="button"
          onClick={() => onSort(field)}
          className={`flex w-full items-center gap-1.5 text-xs font-bold uppercase tracking-wider transition-colors hover:text-slate-800 ${
            active ? 'text-slate-800' : 'text-slate-500'
          } ${className}`}
        >
          <span>{label}</span>
          <SortIcon active={active} />
        </button>
      </th>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[940px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/50 text-left select-none">
            <th scope="col" className="w-12 py-4.5 pl-6 pr-2">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected && !allSelected;
                }}
                onChange={onToggleAll}
                aria-label="Select all items on this page"
                title="Select all items on this page"
                className="h-4 w-4 cursor-pointer rounded border-slate-300 align-middle accent-lab-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lab-600 focus-visible:ring-offset-2"
              />
            </th>
            <SortHeader field="code" label="Code" className="py-4.5 pl-2 pr-4" />
            <SortHeader field="name" label="Name" className="py-4.5 px-4" />

            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Registry</span>
            </th>

            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>{isApparatus ? 'Category' : 'Serial / Item No.'}</span>
            </th>

            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Supplier</span>
            </th>

            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Date In</span>
            </th>

            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Status</span>
            </th>

            {/* Only apparatus rows carry a stock count: a piece of equipment is
                one physical item, so "1" would be noise. */}
            {isApparatus && (
              <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
                <span>Qty</span>
              </th>
            )}

            <th scope="col" className="w-16 py-4.5 pl-2 pr-6 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const key = `${r.itemKind}:${r.itemId}:${r.unitId}`;
            const isMenuOpen = menu?.key === key;
            return (
              <tr
                key={key}
                className={`group transition-colors duration-150 ${
                  selectedCodes.has(r.code) ? 'bg-lab-50/60' : 'hover:bg-slate-50/70'
                }`}
              >
                <td className="w-12 py-4.5 pl-6 pr-2">
                  <input
                    type="checkbox"
                    checked={selectedCodes.has(r.code)}
                    onChange={() => onToggleRow(r.code)}
                    aria-label={`Select barcode ${r.code}`}
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 align-middle accent-lab-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lab-600 focus-visible:ring-offset-2"
                  />
                </td>
                <td className="whitespace-nowrap py-4.5 pl-2 pr-4">
                  <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-800 tnum sm:text-xs">
                    {r.code}
                  </span>
                </td>

                <td className="py-4.5 px-4">
                  <span className="block truncate text-sm font-semibold text-slate-900">{r.name}</span>
                  {r.itemKind === 'EQUIPMENT' && !r.active && (
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-red-700">
                      Archived
                    </span>
                  )}
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                      r.itemKind === 'EQUIPMENT'
                        ? 'border-lab-100 bg-lab-50 text-lab-800'
                        : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                    title={REGISTRY_META[r.itemKind].definition}
                  >
                    {REGISTRY_META[r.itemKind].label}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  {r.itemKind === 'EQUIPMENT' ? (
                    <span className="font-mono text-xs text-slate-700 tnum">
                      {r.serialNumber || <span className="text-slate-500">None</span>}
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-slate-700">
                      {r.category || <span className="text-slate-500">—</span>}
                    </span>
                  )}
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span className="block max-w-[150px] truncate text-xs text-slate-700" title={r.supplier || undefined}>
                    {r.supplier || <span className="text-slate-400">—</span>}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span className="text-xs text-slate-700">
                    {r.dateIn || <span className="text-slate-400">—</span>}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <StatusPill
                    status={r.status}
                    count={statusCount(r)}
                    title={statusTitle(r)}
                  />
                </td>

                {isApparatus && (
                  <td className="whitespace-nowrap py-4.5 px-4">
                    <span className="block font-mono text-sm font-semibold text-slate-800 tnum">
                      {r.availableQuantity}
                      <span className="font-normal text-slate-400"> / {r.totalQuantity}</span>
                    </span>
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">
                      available / total
                    </span>
                  </td>
                )}

                <td className="whitespace-nowrap py-4.5 pl-2 pr-6 text-right">
                  <button
                    type="button"
                    onClick={(ev) => {
                      const rect = ev.currentTarget.getBoundingClientRect();
                      triggerRef.current = ev.currentTarget;
                      setMenu(isMenuOpen ? null : { key, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
                    }}
                    className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                      isMenuOpen ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                    }`}
                    title="More options"
                    aria-label={`More options for ${r.name}`}
                    aria-expanded={isMenuOpen}
                  >
                    <MoreVertical className="h-4.5 w-4.5" aria-hidden />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {menu && menuRow && menuStyle && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => closeMenu()} aria-hidden="true" />
          <div
            ref={menuRef}
            className="fixed z-50 w-56 rounded-xl border border-slate-200 bg-white p-1.5"
            style={menuStyle}
            // Plain buttons in a named group, not role="menu": the APG menu
            // pattern promises arrow-key navigation and a roving tabindex,
            // which this small popover does not implement.
            role="group"
            aria-label={`Options for ${menuRow.name}`}
            // Keep focus on the trigger while the mouse is down: otherwise the
            // mousedown blurs, onBlur closes, and the item unmounts before its
            // click event ever dispatches.
            onMouseDown={(e) => e.preventDefault()}
            onBlur={(e) => {
              // Tabbing past the last item dismisses it instead of leaving an
              // orphaned menu floating over the table.
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closeMenu();
            }}
          >
            <button
              type="button"
              onClick={() => {
                const target = menuRow;
                closeMenu(true);
                onPrint([target]);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Printer className="h-4 w-4 text-slate-500" aria-hidden />
              <span>Print barcode label</span>
            </button>
            {menuRow.itemKind === 'EQUIPMENT' && (
              <button
                type="button"
                onClick={() => {
                  const target = menuRow;
                  closeMenu(true);
                  onEditDetails(target);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <SlidersHorizontal className="h-4 w-4 text-slate-500" aria-hidden />
                <span>Category, supplier &amp; date in</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const target = menuRow;
                closeMenu(true);
                onEdit(target);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Pencil className="h-4 w-4 text-slate-500" aria-hidden />
              <span>Edit item</span>
            </button>
            {menuRow.itemKind === 'APPARATUS' && !menuRow.openingVerified && (menuRow.pendingQuantity ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  const target = menuRow;
                  closeMenu(true);
                  onVerify(target);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <BadgeCheck className="h-4 w-4 text-slate-500" aria-hidden />
                <span>Verify opening count</span>
              </button>
            )}
            {menuRow.itemKind === 'APPARATUS' && (
              <button
                type="button"
                onClick={() => {
                  const target = menuRow;
                  closeMenu(true);
                  onAddItems(target);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <Plus className="h-4 w-4 text-slate-500" aria-hidden />
                <span>Add items to {REGISTRY_META[menuRow.itemKind].label.toLowerCase()}</span>
              </button>
            )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}