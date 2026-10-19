import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { Printer, ArrowLeft, User, Calendar, Package, CheckCircle2 } from 'lucide-react';
import { borrowingApi } from '../../features/queries';
import { electron } from '../../services/electron/bridge';
import { TxnBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/controls';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter, DialogClose } from '../../components/ui/dialog';
import { TableSkeleton, ErrorBanner, EmptyState } from '../../components/ui/states';
import { canProcessReturn, outstandingUnits } from '../../lib/borrowing';
import type { BorrowingItem } from '../../types';

export function BorrowDetailPage() {
  const { transactionId = '' } = useParams();
  const q = useQuery({ queryKey: ['txn', transactionId], queryFn: () => borrowingApi.get(transactionId) });
  const [selected, setSelected] = useState<BorrowingItem | null>(null);

  if (q.isPending) return <TableSkeleton />;
  if (q.isError || !q.data) return <ErrorBanner message="Transaction not found." />;
  const t = q.data;
  const outstanding = outstandingUnits(t);
  const canReturn = canProcessReturn(t);
  const returnHref = `/returns/${t.transactionId}`;
  const settledNote = t.status === 'CANCELLED'
    ? 'This transaction was cancelled. No items are out.'
    : 'All items have been returned. This transaction is settled.';

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Top Header Row with Back Link and Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/borrow"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-500 hover:text-neutral-900 transition-colors mb-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to borrowings</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-neutral-900 sm:text-2xl">
              Transaction <span className="font-mono text-lg sm:text-xl">{t.transactionId.slice(0, 13)}…</span>
            </h1>
            <TxnBadge status={t.status} />
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button variant="secondary" onClick={() => electron()?.print()} className="text-xs py-2 px-3.5">
            <Printer className="h-3.5 w-3.5" />
            <span>Print receipt</span>
          </Button>
        </div>
      </div>

      {/* 1. Borrower Information Card (Displayed First) */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-neutral-100">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 text-neutral-600">
              <User className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-neutral-900">{t.borrower.fullName}</h2>
                <span className="inline-flex items-center rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
                  {t.borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                </span>
              </div>
              <p className="font-mono text-xs text-neutral-500 tnum mt-0.5">
                ID: {t.borrower.studentId}
              </p>
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3.5 text-xs">
          <div>
            <dt className="text-neutral-500 font-medium">College</dt>
            <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.college || '—'}</dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Course / Program</dt>
            <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.course || '—'}</dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Year level</dt>
            <dd className="mt-1 font-semibold text-neutral-900">
              {t.borrower.yearLevel ? `Year ${t.borrower.yearLevel}` : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Instructor</dt>
            <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.instructor || '—'}</dd>
          </div>
        </dl>
      </div>

      {/* 2. List of Items Card (With Item Name, Code, Borrowed, Returned, Outstanding) */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-5">
        <div className="flex items-center justify-between pb-3.5 border-b border-neutral-100">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-neutral-500" />
            <h3 className="text-sm font-semibold text-neutral-900">Borrowed items</h3>
            <span className="inline-flex items-center rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700 tnum">
              {t.items.length}
            </span>
          </div>
          <span className="text-xs text-neutral-500 tnum">
            {outstanding === 0 ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" /> All items returned
              </span>
            ) : (
              `${outstanding} ${outstanding === 1 ? 'unit' : 'units'} outstanding`
            )}
          </span>
        </div>

        <div className="mt-2 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item Name & Code</TableHead>
                <TableHead className="text-center">Borrowed</TableHead>
                <TableHead className="text-center">Returned</TableHead>
                <TableHead className="text-center">Outstanding</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {t.items.map((i, n) => {
                const itemOutstanding = i.quantity - (i.returnedQuantity || 0);
                return (
                  <TableRow key={n}>
                    <TableCell>
                      <p className="font-semibold text-neutral-900 text-sm">{i.name}</p>
                      <p className="font-mono text-xs text-neutral-500 tnum">
                        {i.code} · {i.itemKind}
                      </p>
                    </TableCell>
                    <TableCell className="text-center tnum text-xs sm:text-sm text-neutral-900 font-medium">
                      {i.quantity}
                    </TableCell>
                    <TableCell className="text-center tnum text-xs sm:text-sm text-neutral-900 font-medium">
                      {i.returnedQuantity}
                    </TableCell>
                    <TableCell className="text-center tnum text-xs sm:text-sm font-semibold">
                      <span className={itemOutstanding > 0 ? 'text-amber-800' : 'text-emerald-700'}>
                        {itemOutstanding}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(i)}
                        className="btn-secondary py-1 px-2.5 text-xs font-medium hover:border-neutral-400"
                        aria-label={`View details for ${i.name}`}
                      >
                        Details
                      </button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {t.items.length === 0 && <EmptyState title="No items" />}

        {/* Footer info or action */}
        <div className="mt-4 pt-3.5 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-neutral-500">
            {canReturn ? (
              <span>Items can be checked in via the returns desk.</span>
            ) : (
              <span className="text-emerald-700 font-medium">{settledNote}</span>
            )}
          </div>
          {canReturn && (
            <Link to={returnHref} className="btn-primary inline-flex text-xs py-2 px-4">
              Process return
            </Link>
          )}
        </div>
      </div>

      {/* 3. Transaction Schedule & Log Details Card */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-5">
        <div className="flex items-center gap-2 mb-3">
          <Calendar className="h-4 w-4 text-neutral-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Transaction Schedule & Log</h3>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <dt className="text-neutral-500 font-medium">Date & Time Borrowed</dt>
            <dd className="mt-1 tnum font-semibold text-neutral-900">
              {new Date(t.borrowedAt).toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Expected Return</dt>
            <dd className="mt-1 tnum font-semibold text-neutral-900">
              {new Date(t.expectedReturnAt).toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Processed By (Staff ID)</dt>
            <dd className="mt-1 tnum font-mono font-semibold text-neutral-900">
              {t.processedBy.slice(0, 10)}…
            </dd>
          </div>
        </dl>
      </div>

      {/* Item Details Dialog (Without Notes, With Item Name) */}
      <Dialog open={selected !== null} onOpenChange={(v) => { if (!v) setSelected(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>{selected?.name}</DialogTitle>
              <DialogDescription>
                Unit code <span className="font-mono font-semibold text-neutral-900">{selected?.code}</span> · {selected?.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'}
              </DialogDescription>
            </div>
            <DialogClose onClose={() => setSelected(null)} />
          </DialogHeader>
          {selected && (
            <DialogBody className="pt-2">
              <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
                <dl className="grid gap-3.5 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-neutral-500">Item Name</dt>
                    <dd className="mt-0.5 font-semibold text-neutral-900">{selected.name}</dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Unit Code</dt>
                    <dd className="mt-0.5 tnum font-mono font-semibold text-neutral-900">{selected.code}</dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Quantity Borrowed</dt>
                    <dd className="mt-0.5 tnum font-semibold text-neutral-900">{selected.quantity}</dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Quantity Returned</dt>
                    <dd className="mt-0.5 tnum font-semibold text-neutral-900">{selected.returnedQuantity}</dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Outstanding</dt>
                    <dd className="mt-0.5 tnum font-bold text-neutral-900">
                      {selected.quantity - selected.returnedQuantity}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Condition before borrow</dt>
                    <dd className="mt-0.5 font-semibold text-neutral-900 capitalize">
                      {selected.conditionBefore.toLowerCase()}
                    </dd>
                  </div>
                </dl>
              </div>
            </DialogBody>
          )}
          <DialogFooter className="mt-5 border-t border-neutral-100 pt-4">
            <Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>
            {canReturn && (
              <Link to={returnHref} className="btn-primary inline-flex">Process return</Link>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
