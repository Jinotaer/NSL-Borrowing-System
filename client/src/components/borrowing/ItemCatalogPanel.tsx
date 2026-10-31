import type { RefObject } from 'react';
import { Search, X, Check, Plus, ScanLine, FlaskConical } from 'lucide-react';
import type { Chemical, InventoryItem } from '../../types';
import { isChemicalCode, isUnitCode } from '../../lib/scan';
import { cartKey, type CartItem } from '../../stores/transactionStore';
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from '../../components/ui/table';
import { ErrorBanner } from '../../components/ui/states';
import { StatusPill } from '../../components/registry/StatusPill';
import { isLendable, statusCount, statusTitle } from '../../components/registry/types';
import type { useBarcodeSubmit } from '../../hooks/useBarcodeScanner';

interface ItemCatalogPanelProps {
  query: string;
  onQueryChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement>;
  scan: ReturnType<typeof useBarcodeSubmit>;
  scanning: boolean;
  localErr: string;
  onClearLocalErr: () => void;
  lastAdded: { code: string; name: string; quantity: number } | null;
  catalog: { isPending: boolean; data?: { items: InventoryItem[] } };
  chemicalCatalog: { isPending: boolean; data?: { items: Chemical[] } };
  items: CartItem[];
  onAddItem: (row: InventoryItem) => void;
  onAddChemical: (chemical: Chemical) => void;
}

export function ItemCatalogPanel({
  query, onQueryChange, inputRef, scan, scanning, localErr, onClearLocalErr,
  lastAdded, catalog, chemicalCatalog, items, onAddItem, onAddChemical,
}: ItemCatalogPanelProps) {
  return (
        <div className="lg:col-span-6 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
          <div>
            <label htmlFor="item-scan-search" className="label flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold text-neutral-900">
                <ScanLine className="h-4 w-4 text-[#0F5C6E]" />
                Scan item barcode or search
              </span>
              <span className="text-xs font-normal text-neutral-500">
                {scanning ? 'Looking up…' : 'Scan once — adds automatically'}
              </span>
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                id="item-scan-search"
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  const next = e.target.value;
                  onQueryChange(next);
                  if (localErr) onClearLocalErr();
                  if (isUnitCode(next) || isChemicalCode(next)) {
                    onQueryChange('');
                    scan.submit(next);
                  }
                }}
                onKeyDown={scan.onKeyDown}
                placeholder="Scan barcode — adds automatically, or search name, code, serial…"
                className="input pl-10 pr-9 font-mono text-sm"
                autoComplete="off"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    onQueryChange('');
                    onClearLocalErr();
                    inputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 hover:text-neutral-700"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs text-neutral-500">
              Scan once — no Enter needed. The box clears for the next item. You can also browse and click
              &ldquo;Add&rdquo; below.
            </p>
          </div>

          {localErr ? (
            <ErrorBanner message={localErr} onRetry={() => onClearLocalErr()} />
          ) : lastAdded ? (
            <div
              className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
              role="status"
              aria-live="polite"
            >
              <Check className="h-4 w-4 shrink-0" />
              <span>Added <strong className="font-mono">{lastAdded.code}</strong> — {lastAdded.name}
                {lastAdded.quantity > 1 && <strong className="tnum"> ×{lastAdded.quantity}</strong>}
              </span>
            </div>
          ) : null}

          {/* Combined Inventory Results List */}
          <div className="pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {query ? `Search results for "${query}"` : 'Available inventory'}
              </span>
              <span className="text-xs text-neutral-400 tnum">
                {catalog.data?.items?.length ?? 0} item{(catalog.data?.items?.length ?? 0) === 1 ? '' : 's'}
              </span>
            </div>

          {catalog.isPending ? (
            <p className="py-8 text-center text-sm text-neutral-400">Loading items…</p>
          ) : (catalog.data?.items ?? []).length === 0 ? (
            <div className="py-8 text-center text-sm text-neutral-500">
              No matching items found{query ? ` for "${query}"` : ''}.
            </div>
          ) : (
            <div className="max-h-[290px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {catalog.data?.items.map((row) => {
                    const key = cartKey(row.itemKind, row.itemId, row.unitId);
                    const line = items.find((i) => i.key === key);
                    const available = isLendable(row);
                    return (
                      <TableRow key={key}>
                        <TableCell>
                          <p className="font-semibold text-neutral-900">{row.name}</p>
                          <p className="font-mono text-xs text-neutral-500">
                            {row.code} · {row.itemKind}{row.serialNumber ? ` · SN: ${row.serialNumber}` : ''}
                            {row.itemKind === 'APPARATUS' && ` · ${row.availableQuantity} available`}
                          </p>
                        </TableCell>
                        <TableCell>
                          <StatusPill
                            status={row.status}
                            count={statusCount(row)}
                            title={statusTitle(row)}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          {line ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200/60">
                              <Check className="h-3 w-3" /> Added{line && line.itemKind !== 'CHEMICAL' && line.quantity > 1 ? ` ×${line.quantity}` : ''}
                            </span>
                          ) : available ? (
                            <button
                              type="button"
                              onClick={() => onAddItem(row)}
                              className="btn-secondary py-1 px-3 text-xs inline-flex items-center gap-1 font-medium hover:border-neutral-400"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </button>
                          ) : (
                            <span className="text-xs text-neutral-400">
                              {row.itemKind === 'APPARATUS' && row.openingVerified === false
                                ? 'Count not verified'
                                : row.status.toLowerCase().replace(/_/g, ' ')}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Chemicals are consumables, so they use an amount instead of a
              status/quantity. Scanning one adds a cart line awaiting mL/g. */}
          <div className="border-t border-neutral-100 pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                Chemicals (consumables)
              </span>
              <span className="text-xs text-neutral-400 tnum">
                {chemicalCatalog.data?.items?.length ?? 0} chemical
                {(chemicalCatalog.data?.items?.length ?? 0) === 1 ? '' : 's'}
              </span>
            </div>

            {chemicalCatalog.isPending ? (
              <p className="py-6 text-center text-sm text-neutral-400">Loading chemicals…</p>
            ) : (chemicalCatalog.data?.items ?? []).length === 0 ? (
              <div className="py-6 text-center text-sm text-neutral-500">
                No matching chemicals found{query ? ` for "${query}"` : ''}.
              </div>
            ) : (
              <div className="max-h-[230px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Chemical</TableHead>
                      <TableHead>Remaining</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {chemicalCatalog.data?.items.map((chemical) => {
                      const key = cartKey('CHEMICAL', chemical.chemicalId, chemical.chemicalId);
                      const added = items.some((i) => i.key === key);
                      const unit = chemical.unit === 'ML' ? 'mL' : 'g';
                      return (
                        <TableRow key={key}>
                          <TableCell>
                            <p className="font-semibold text-neutral-900">{chemical.name}</p>
                            <p className="font-mono text-xs text-neutral-500">
                              {chemical.code}
                              {chemical.specification ? ` · ${chemical.specification}` : ''}
                            </p>
                          </TableCell>
                          <TableCell>
                            <span className="text-xs font-medium text-neutral-700 tnum">
                              {chemical.remainingAmount} {unit}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            {added ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200/60 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                <Check className="h-3 w-3" /> Added
                              </span>
                            ) : chemical.remainingAmount > 0 ? (
                              <button
                                type="button"
                                onClick={() => onAddChemical(chemical)}
                                className="btn-secondary inline-flex items-center gap-1 px-3 py-1 text-xs font-medium hover:border-neutral-400"
                              >
                                <Plus className="h-3.5 w-3.5" /> Add
                              </button>
                            ) : (
                              <span className="text-xs text-neutral-400">No stock</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      </div>
  );
}
