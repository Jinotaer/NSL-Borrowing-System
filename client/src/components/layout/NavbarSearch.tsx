import type { RefObject } from 'react';
import {
  Search, X, ArrowRight, Loader2, type LucideIcon,
} from 'lucide-react';
import type { InventoryItem, BorrowingTransaction } from '../../types';

interface NavbarSearchProps {
  containerRef: RefObject<HTMLDivElement>;
  inputRef: RefObject<HTMLInputElement>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  debouncedQuery: string;
  results: {
    isLoading: boolean;
    data?: { items: InventoryItem[]; txns: BorrowingTransaction[] };
  };
  flatResults: Array<{ type: 'page' | 'item' | 'txn'; data: any }>;
  matchedPages: Array<{ title: string; path: string; desc: string; icon: LucideIcon }>;
  onSelect: (result: { type: 'page' | 'item' | 'txn'; data: any }) => void;
  onSearchInventory: (query: string) => void;
}

export function NavbarSearch({
  containerRef, inputRef, open, onOpenChange, query, onQueryChange, onKeyDown,
  debouncedQuery, results, flatResults, matchedPages, onSelect, onSearchInventory,
}: NavbarSearchProps) {
  return (
        <div ref={containerRef} className="relative">
          {open ? (
            <div className="flex items-center gap-2 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 shadow-sm transition-all focus-within:border-[#0F5C6E] focus-within:ring-1 focus-within:ring-[#0F5C6E]">
              <Search className="h-4 w-4 shrink-0 text-neutral-400" />
              <input
                ref={inputRef}
                type="text"
                placeholder="Search items, loans, pages... (Ctrl+K)"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={onKeyDown}
                className="w-48 sm:w-72 bg-transparent text-sm text-neutral-800 placeholder:text-neutral-400 outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => onQueryChange('')}
                  className="rounded p-0.5 text-neutral-400 hover:text-neutral-600 focus:outline-none"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onOpenChange(true)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
              aria-label="Search"
              title="Search items, loans, pages (Ctrl+K)"
            >
              <Search className="h-4.5 w-4.5" />
            </button>
          )}

          {/* Search Results Dropdown */}
          {open && debouncedQuery.length >= 1 && (
            <div
              className="absolute right-0 top-full z-50 mt-2 w-80 sm:w-[460px] max-h-[460px] overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl shadow-neutral-900/10"
              role="listbox"
            >
              {results.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F5C6E]" />
                  <span>Searching laboratory records…</span>
                </div>
              ) : flatResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  <p className="font-medium text-slate-700">No direct matches for &ldquo;{debouncedQuery}&rdquo;</p>
                  <button
                    type="button"
                    onClick={() => onSearchInventory(debouncedQuery)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-1.5 font-semibold text-[#0F5C6E] hover:bg-neutral-200/80 transition-colors"
                  >
                    <span>Search inventory table</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Matching Pages */}
                  {matchedPages.length > 0 && (
                    <div>
                      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Pages</p>
                      <div className="space-y-0.5">
                        {matchedPages.map((p) => {
                          const Icon = p.icon;
                          return (
                            <button
                              key={p.path}
                              type="button"
                              onClick={() => onSelect({ type: 'page', data: p })}
                              className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-neutral-100"
                            >
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-[#0F5C6E]">
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-neutral-900">{p.title}</p>
                                <p className="truncate text-[11px] text-slate-500">{p.desc}</p>
                              </div>
                              <ArrowRight className="h-3.5 w-3.5 text-neutral-400" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Matching Inventory Items */}
                  {(results.data?.items ?? []).length > 0 && (
                    <div>
                      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Inventory Items
                      </p>
                      <div className="space-y-0.5">
                        {results.data!.items.map((item) => (
                          <button
                            key={item.unitId || item.code}
                            type="button"
                            onClick={() => onSelect({ type: 'item', data: item })}
                            className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-neutral-100"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-xs font-semibold text-neutral-900">{item.name}</span>
                                <span className="font-mono text-[11px] font-medium text-slate-500 tnum">
                                  {item.code}
                                </span>
                              </div>
                              <p className="truncate text-[11px] text-slate-400">
                                {item.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'} &middot; {item.catalogCode}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                item.status === 'AVAILABLE'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : item.status === 'BORROWED'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {item.status}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Matching Borrowings */}
                  {(results.data?.txns ?? []).length > 0 && (
                    <div>
                      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Borrowings &amp; Loans
                      </p>
                      <div className="space-y-0.5">
                        {results.data!.txns.map((t) => (
                          <button
                            key={t.transactionId}
                            type="button"
                            onClick={() => onSelect({ type: 'txn', data: t })}
                            className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-neutral-100"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[#0F5C6E] tnum">
                                  {t.transactionId}
                                </span>
                                <span className="truncate text-xs font-medium text-neutral-800">
                                  {t.borrower.fullName}
                                </span>
                              </div>
                              <p className="truncate text-[11px] text-slate-400">
                                {t.item.name} ({t.item.code})
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                t.status === 'ACTIVE' && new Date(t.expectedReturnAt).getTime() < Date.now()
                                  ? 'bg-red-50 text-red-700'
                                  : t.status === 'ACTIVE'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-blue-50 text-blue-700'
                              }`}
                            >
                              {t.status === 'ACTIVE' && new Date(t.expectedReturnAt).getTime() < Date.now()
                                ? 'Overdue'
                                : t.status === 'ACTIVE'
                                  ? 'Active'
                                  : 'Returned'}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Search footer */}
              <div className="mt-2 flex items-center justify-between border-t border-neutral-100 px-2.5 pt-2 text-[11px] text-slate-400">
                <span>Press ↵ to select</span>
                <span>ESC to close</span>
              </div>
            </div>
          )}
        </div>
  );
}
