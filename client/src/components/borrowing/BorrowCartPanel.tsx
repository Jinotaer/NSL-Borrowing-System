import { Trash2, Plus, Minus } from 'lucide-react';
import type { CartItem } from '../../stores/transactionStore';
import {
  Table, TableHeader, TableBody, TableFooter, TableRow, TableHead, TableCell,
} from '../../components/ui/table';

interface BorrowCartPanelProps {
  items: CartItem[];
  totalLendableUnits: number;
  chemicalLineCount: number;
  onSetQuantity: (key: string, quantity: number) => void;
  onSetAmount: (key: string, amount: string) => void;
  onRemove: (key: string) => void;
}

export function BorrowCartPanel({
  items, totalLendableUnits, chemicalLineCount, onSetQuantity, onSetAmount, onRemove,
}: BorrowCartPanelProps) {
  return (
        <div className="lg:col-span-6 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
            <h3 className="font-semibold text-neutral-900 text-sm flex items-center gap-2">
              <span>Current transaction</span>
              <span className="inline-flex items-center justify-center rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700 tnum">
                {items.length}
              </span>
            </h3>
            {items.length > 0 && (
              <span className="text-xs text-neutral-500 tnum">
                {totalLendableUnits} {totalLendableUnits === 1 ? 'unit' : 'units'}
                {chemicalLineCount > 0 && ` · ${chemicalLineCount} chemical${chemicalLineCount === 1 ? '' : 's'}`}
              </span>
            )}
          </div>

          {items.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-neutral-600">No items added yet</p>
              <p className="mt-1 text-xs text-neutral-400">
                Scan a barcode or click &ldquo;Add&rdquo; on the right.
              </p>
            </div>
          ) : (
            <div className="mt-3 max-h-[340px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead className="text-center">Qty / amount used</TableHead>
                    <TableHead>Cond</TableHead>
                    <TableHead className="w-8"><span className="sr-only">Remove</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((i) => (
                    <TableRow key={i.key}>
                      <TableCell className="font-semibold text-neutral-900 max-w-[130px]">
                        <span className="block truncate text-xs sm:text-sm" title={i.name}>
                          {i.name}
                        </span>
                      </TableCell>
                      <TableCell className="tnum font-mono text-xs text-neutral-600">{i.code}</TableCell>
                      <TableCell className="tnum font-medium text-neutral-900 text-center text-xs sm:text-sm">
                        {i.itemKind === 'CHEMICAL' ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <div className="inline-flex items-center overflow-hidden rounded-md border border-neutral-300 bg-white focus-within:border-lab-600 focus-within:ring-1 focus-within:ring-lab-600">
                              <input
                                type="number"
                                min="0.001"
                                step="0.001"
                                max={i.remainingAmount}
                                value={i.amount}
                                onChange={(e) => onSetAmount(i.key, e.target.value)}
                                aria-label={`Amount of ${i.name} used in ${i.unit === 'ML' ? 'millilitres' : 'grams'}`}
                                placeholder="0"
                                className="w-16 bg-white px-2 py-1 text-right text-sm tnum focus:outline-none"
                              />
                              <span className="border-l border-neutral-200 bg-neutral-50 px-1.5 py-1 text-[10px] font-semibold uppercase text-neutral-600">
                                {i.unit === 'ML' ? 'mL' : 'g'}
                              </span>
                            </div>
                            <span className="text-[10px] text-neutral-400 tnum">
                              of {i.remainingAmount} {i.unit === 'ML' ? 'mL' : 'g'} available
                            </span>
                          </div>
                        ) : i.itemKind === 'EQUIPMENT' ? (
                          <span className="inline-flex min-w-8 justify-center rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-sm font-semibold">
                            {i.quantity}
                          </span>
                        ) : (
                          <span className="inline-flex items-center overflow-hidden rounded-md border border-neutral-300 bg-white">
                            <button
                              type="button"
                              onClick={() => onSetQuantity(i.key, i.quantity - 1)}
                              disabled={i.quantity <= 1}
                              aria-label={`One fewer ${i.name}`}
                              title={`One fewer ${i.name}`}
                              className="px-1.5 py-1 text-neutral-600 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-8 border-x border-neutral-200 bg-neutral-50 px-1.5 py-1 text-center text-sm font-semibold">
                              {i.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onSetQuantity(i.key, i.quantity + 1)}
                              disabled={i.quantity >= (i.maxQuantity ?? 500)}
                              aria-label={`One more ${i.name}`}
                              title={`One more ${i.name}`}
                              className="px-1.5 py-1 text-neutral-600 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-neutral-600">
                        {i.itemKind === 'CHEMICAL'
                          ? '—'
                          : i.conditionBefore === 'GOOD' ? 'Good' : 'Fair'}
                      </TableCell>
                      <TableCell className="text-right">
                        <button
                          type="button"
                          onClick={() => onRemove(i.key)}
                          className="text-neutral-400 hover:text-red-700 transition-colors p-1"
                          aria-label={`Remove ${i.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={2} className="font-semibold text-neutral-900 text-xs sm:text-sm">Total</TableCell>
                    <TableCell className="tnum font-semibold text-neutral-900 text-center text-xs sm:text-sm">
                      {totalLendableUnits} unit{totalLendableUnits === 1 ? '' : 's'}
                      {chemicalLineCount > 0 && (
                        <span className="ml-1 font-normal text-neutral-500">
                          + {chemicalLineCount} chem
                        </span>
                      )}
                    </TableCell>
                    <TableCell colSpan={2} />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </div>
  );
}
