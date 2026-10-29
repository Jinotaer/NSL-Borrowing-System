import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  SlidersHorizontal,
  Pencil,
  Printer,
  Archive,
  ArchiveRestore,
  PackagePlus,
  MoreVertical,
} from 'lucide-react';
import type { Chemical } from '../../types';
import { Button } from '../ui/controls';
import { EmptyState } from '../ui/states';

const unitLabel = (chemical: Chemical) => (chemical.unit === 'ML' ? 'mL' : 'g');

// Consumables are a balance, not a countable item: the same barcode is scanned
// on every use, so the row leads with remaining stock and stock actions.
export function ChemicalsTable({
  rows,
  canArchive,
  selectedCodes,
  onToggleRow,
  onToggleAll,
  onPrint,
  onReceive,
  onAdjust,
  onEdit,
  onArchive,
  onRestore,
  onAdd,
}: {
  rows: Chemical[];
  canArchive: boolean;
  selectedCodes: Set<string>;
  onToggleRow: (code: string) => void;
  onToggleAll: () => void;
  onPrint: (chemical: Chemical) => void;
  onReceive: (chemical: Chemical) => void;
  onAdjust: (chemical: Chemical) => void;
  onEdit: (chemical: Chemical) => void;
  onArchive: (chemical: Chemical) => void;
  onRestore: (chemical: Chemical) => void;
  onAdd: () => void;
}) {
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

  const menuRow = menu ? rows.find((r) => r.chemicalId === menu.key) : undefined;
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

  if (rows.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          title="No chemicals registered yet"
          body="Register a liquid or powder with its package size to start tracking stock and usage."
          action={<Button onClick={onAdd} className="mt-2 text-xs">Add chemical</Button>}
        />
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse text-left">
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
                aria-label="Select all chemicals on this page"
                title="Select all chemicals on this page"
                className="h-4 w-4 cursor-pointer rounded border-slate-300 align-middle accent-lab-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lab-600 focus-visible:ring-offset-2"
              />
            </th>
            <th scope="col" className="py-4.5 pl-2 pr-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Code
            </th>
            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Chemical
            </th>
            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Package
            </th>
            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Supplier
            </th>
            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Date In
            </th>
            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Remaining
            </th>
            <th scope="col" className="py-4.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              Status
            </th>
            <th scope="col" className="w-16 py-4.5 pl-2 pr-6 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((chemical) => {
            const isMenuOpen = menu?.key === chemical.chemicalId;
            return (
              <tr
                key={chemical.chemicalId}
                className={`group transition-colors duration-150 ${
                  selectedCodes.has(chemical.code) ? 'bg-lab-50/60' : 'hover:bg-slate-50/70'
                }`}
              >
                <td className="w-12 py-4.5 pl-6 pr-2">
                  <input
                    type="checkbox"
                    checked={selectedCodes.has(chemical.code)}
                    onChange={() => onToggleRow(chemical.code)}
                    aria-label={`Select barcode ${chemical.code}`}
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 align-middle accent-lab-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lab-600 focus-visible:ring-offset-2"
                  />
                </td>
                <td className="whitespace-nowrap py-4.5 pl-2 pr-4">
                  <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-800 tnum sm:text-xs">
                    {chemical.code}
                  </span>
                </td>

                <td className="py-4.5 px-4">
                  <span className="block truncate text-sm font-semibold text-slate-900">
                    {chemical.name}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {chemical.form === 'LIQUID' ? 'Liquid' : 'Powder'}
                    {chemical.specification ? ` · ${chemical.specification}` : ''}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span className="block text-xs font-medium text-slate-700">
                    {chemical.packageLabel}
                  </span>
                  <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    {chemical.packageSize} {unitLabel(chemical)} each
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span className="block max-w-[150px] truncate text-xs text-slate-700" title={chemical.supplier || undefined}>
                    {chemical.supplier || <span className="text-slate-400">—</span>}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span className="text-xs text-slate-700">
                    {chemical.dateIn || <span className="text-slate-400">—</span>}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span className="block font-mono text-sm font-semibold text-slate-800 tnum">
                    {chemical.remainingAmount}
                    <span className="font-normal text-slate-400"> {unitLabel(chemical)}</span>
                  </span>
                  <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    ≈ {chemical.approximatePackages} {chemical.packageLabel.toLowerCase()}
                    {chemical.approximatePackages === 1 ? '' : 's'}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 px-4">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                      chemical.active
                        ? 'border-emerald-200/80 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${chemical.active ? 'bg-emerald-500' : 'bg-slate-400'}`}
                      aria-hidden="true"
                    />
                    {chemical.active ? 'Active' : 'Archived'}
                  </span>
                </td>

                <td className="whitespace-nowrap py-4.5 pl-2 pr-6 text-right">
                  <button
                    type="button"
                    onClick={(ev) => {
                      const rect = ev.currentTarget.getBoundingClientRect();
                      triggerRef.current = ev.currentTarget;
                      setMenu(
                        isMenuOpen
                          ? null
                          : {
                              key: chemical.chemicalId,
                              top: rect.top,
                              bottom: rect.bottom,
                              left: rect.left,
                              right: rect.right,
                            },
                      );
                    }}
                    className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                      isMenuOpen
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                    }`}
                    title="More options"
                    aria-label={`More options for ${chemical.name}`}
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
            role="group"
            aria-label={`Options for ${menuRow.name}`}
            onMouseDown={(e) => e.preventDefault()}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closeMenu();
            }}
          >
            <button
              type="button"
              disabled={!menuRow.active}
              onClick={() => {
                const target = menuRow;
                closeMenu(true);
                onReceive(target);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <PackagePlus className="h-4 w-4 text-slate-500" aria-hidden />
              <span>Receive stock</span>
            </button>
            <button
              type="button"
              disabled={!menuRow.active}
              onClick={() => {
                const target = menuRow;
                closeMenu(true);
                onAdjust(target);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-500" aria-hidden />
              <span>Adjust stock</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const target = menuRow;
                closeMenu(true);
                onPrint(target);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Printer className="h-4 w-4 text-slate-500" aria-hidden />
              <span>Print barcode label</span>
            </button>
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
              <span>Edit chemical</span>
            </button>
            {menuRow.active && canArchive && (
              <button
                type="button"
                onClick={() => {
                  const target = menuRow;
                  closeMenu(true);
                  onArchive(target);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-red-700"
              >
                <Archive className="h-4 w-4 text-slate-500" aria-hidden />
                <span>Archive chemical</span>
              </button>
            )}
            {!menuRow.active && canArchive && (
              <button
                type="button"
                onClick={() => {
                  const target = menuRow;
                  closeMenu(true);
                  onRestore(target);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <ArchiveRestore className="h-4 w-4 text-slate-500" aria-hidden />
                <span>Restore chemical</span>
              </button>
            )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
