import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { Printer, ArrowLeft, User, Calendar, Package, CheckCircle2 } from 'lucide-react';
import { borrowingApi, qk } from '../../features/queries';
import { electron } from '../../services/electron/bridge';
import { TxnBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/controls';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/ui/table';
import { TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { canProcessReturn, outstandingUnits } from '../../lib/borrowing';

// One physical item's record. The batch it belongs to is one click away, but the
// return action here is item-scoped: the returns desk hands back one object.
export function BorrowDetailPage() {
  const { transactionId = '' } = useParams();
  const q = useQuery({ queryKey: qk.txn(transactionId), queryFn: () => borrowingApi.get(transactionId) });

  if (q.isPending) return <TableSkeleton />;
  if (q.isError || !q.data) return <ErrorBanner message="Transaction not found." />;
  const t = q.data;
  const canReturn = canProcessReturn(t);
  const outstanding = outstandingUnits(t);
  const returnHref = `/returns/${t.transactionId}`;
  const settledNote = t.status === 'CANCELLED'
    ? 'This transaction was cancelled. The item is not out.'
    : 'This item has been returned. The transaction is settled.';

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
              Transaction <span className="font-mono text-lg sm:text-xl">{t.transactionId}</span>
            </h1>
            <TxnBadge status={t.status} />
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Batch{' '}
            <Link
              to={`/borrow/batches/${t.batchId}`}
              className="font-mono font-semibold text-neutral-600 hover:text-neutral-900 hover:underline tnum"
            >
              {t.batchId}
            </Link>
            {t.batch && <> &middot; {t.batch.itemCount} {t.batch.itemCount === 1 ? 'item' : 'items'}</>}
          </p>
        </div>

        {/* <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button variant="secondary" onClick={() => electron()?.print()} className="text-xs py-2 px-3.5">
            <Printer className="h-3.5 w-3.5" />
            <span>Print receipt</span>
          </Button>
        </div> */}
      </div>

      {/* 1. Borrower Information Card */}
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

        <dl className={`grid grid-cols-2 gap-4 pt-3.5 text-xs ${t.borrower.borrowerType === 'FACULTY' ? 'sm:grid-cols-2' : 'sm:grid-cols-4'}`}>
          <div>
            <dt className="text-neutral-500 font-medium">College</dt>
            <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.college || '-'}</dd>
          </div>
          {t.borrower.borrowerType === 'FACULTY' ? (
            <div>
              <dt className="text-neutral-500 font-medium">Department</dt>
              <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.department || '-'}</dd>
            </div>
          ) : (
            <>
              <div>
                <dt className="text-neutral-500 font-medium">Course / Program</dt>
                <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.course || '-'}</dd>
              </div>
              <div>
                <dt className="text-neutral-500 font-medium">Year level</dt>
                <dd className="mt-1 font-semibold text-neutral-900">
                  {t.borrower.yearLevel ? `Year ${t.borrower.yearLevel}` : '-'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500 font-medium">Instructor</dt>
                <dd className="mt-1 font-semibold text-neutral-900">{t.borrower.instructor || '-'}</dd>
              </div>
            </>
          )}
        </dl>
      </div>

      {/* 2. The equipment unit or apparatus group on this transaction */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-5">
        <div className="flex items-center justify-between pb-3.5 border-b border-neutral-100">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-neutral-500" />
            <h3 className="text-sm font-semibold text-neutral-900">Item</h3>
          </div>
          <span className="text-xs text-neutral-500 tnum">
            {t.status === 'ACTIVE' ? (
              `${outstanding} of ${t.item.quantity} outstanding`
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" /> Returned
              </span>
            )}
          </span>
        </div>

        <div className="mt-2 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Unit code</TableHead>
                <TableHead>Registry</TableHead>
                <TableHead className="text-center">Qty</TableHead>
                <TableHead>Returned</TableHead>
                <TableHead>Condition before</TableHead>
                <TableHead className="text-right">Returned at</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>
                  <p className="font-semibold text-neutral-900 text-sm">{t.item.name}</p>
                  <p className="font-mono text-xs text-neutral-500 tnum">{t.item.catalogCode}</p>
                </TableCell>
                <TableCell className="tnum font-mono text-xs text-neutral-700">{t.item.code}</TableCell>
                <TableCell className="text-xs text-neutral-700">
                  {t.item.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'}
                </TableCell>
                <TableCell className="tnum text-center text-xs text-neutral-700">{t.item.quantity}</TableCell>
                <TableCell className="tnum text-xs text-neutral-700">
                  {t.item.returnedQuantity} of {t.item.quantity}
                </TableCell>
                <TableCell className="text-xs text-neutral-700 capitalize">
                  {t.item.conditionBefore.toLowerCase()}
                </TableCell>
                <TableCell className="text-right text-xs text-neutral-700 tnum">
                  {t.returnedAt ? new Date(t.returnedAt).toLocaleString() : '-'}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>

        <div className="mt-4 pt-3.5 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-neutral-500">
            {canReturn ? (
              <span>
                {outstanding} piece{outstanding === 1 ? '' : 's'} still out. Open the return form to hand them back.
              </span>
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
          <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Transaction Schedule &amp; Log</h3>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <dt className="text-neutral-500 font-medium">Date &amp; Time Borrowed</dt>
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
            <dt className="text-neutral-500 font-medium">Returned At</dt>
            <dd className="mt-1 tnum font-semibold text-neutral-900">
              {t.returnedAt ? new Date(t.returnedAt).toLocaleString() : '-'}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Processed By</dt>
            <dd className="mt-1 font-semibold text-neutral-900">
              {t.processedByName || 'Unknown staff'}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
