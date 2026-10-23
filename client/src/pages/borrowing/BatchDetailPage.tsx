import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { Printer, ArrowLeft, User, Calendar, Package } from 'lucide-react';
import { borrowingApi, qk } from '../../features/queries';
import { electron } from '../../services/electron/bridge';
import { TxnBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/controls';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/ui/table';
import { TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { batchStatusOfTransactions } from '../../lib/borrowing';

// The receipt for one borrow action. Every physical item staff scanned is a
// BorrowingTransaction here, each with its own TXN code; this page is the only
// place that puts the sibling items back together.
export function BatchDetailPage() {
  const { batchId = '' } = useParams();
  const q = useQuery({ queryKey: qk.batch(batchId), queryFn: () => borrowingApi.getBatch(batchId) });

  if (q.isPending) return <TableSkeleton />;
  if (q.isError || !q.data) return <ErrorBanner message="Borrow batch not found." />;
  const batch = q.data;
  const status = batch.status ?? batchStatusOfTransactions(batch.transactions);
  const totalUnits = batch.transactions.reduce((n, t) => n + t.item.quantity, 0);
  const returnedUnits = batch.transactions.reduce((n, t) => n + t.item.returnedQuantity, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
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
              Borrow batch <span className="font-mono text-lg sm:text-xl">{batch.batchId}</span>
            </h1>
            <TxnBadge status={status} />
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            {totalUnits} {totalUnits === 1 ? 'unit' : 'units'} across {batch.transactions.length}{' '}
            {batch.transactions.length === 1 ? 'transaction' : 'transactions'} &middot; borrowed in one action
          </p>
        </div>

        {/* <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button variant="secondary" onClick={() => electron()?.print()} className="text-xs py-2 px-3.5">
            <Printer className="h-3.5 w-3.5" />
            <span>Print receipt</span>
          </Button>
        </div> */}
      </div>

      {/* Borrower Information Card */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-neutral-100">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 text-neutral-600">
              <User className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-neutral-900">{batch.borrower.fullName}</h2>
                <span className="inline-flex items-center rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
                  {batch.borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                </span>
              </div>
              <p className="font-mono text-xs text-neutral-500 tnum mt-0.5">
                ID: {batch.borrower.studentId}
              </p>
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3.5 text-xs">
          <div>
            <dt className="text-neutral-500 font-medium">College</dt>
            <dd className="mt-1 font-semibold text-neutral-900">{batch.borrower.college || '-'}</dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">
              {batch.borrower.borrowerType === 'FACULTY' ? 'Department' : 'Course / Program'}
            </dt>
            <dd className="mt-1 font-semibold text-neutral-900">
              {batch.borrower.borrowerType === 'FACULTY'
                ? batch.borrower.department || '-'
                : batch.borrower.course || '-'}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Borrowed At</dt>
            <dd className="mt-1 tnum font-semibold text-neutral-900">
              {new Date(batch.borrowedAt).toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 font-medium">Expected Return</dt>
            <dd className="mt-1 tnum font-semibold text-neutral-900">
              {new Date(batch.expectedReturnAt).toLocaleString()}
            </dd>
          </div>
        </dl>
      </div>

      {/* Items in this batch, one transaction each */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-5">
        <div className="flex items-center justify-between pb-3.5 border-b border-neutral-100">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-neutral-500" />
            <h3 className="text-sm font-semibold text-neutral-900">Items in this batch</h3>
          </div>
          <span className="text-xs text-neutral-500 tnum">
            {returnedUnits} of {totalUnits} units returned
          </span>
        </div>

        <div className="mt-2 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Transaction</TableHead>
                <TableHead>Item</TableHead>
                <TableHead>Return by</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batch.transactions.map((t) => (
                <TableRow key={t.transactionId}>
                  <TableCell className="font-mono text-xs font-semibold text-neutral-700 tnum">
                    {t.transactionId}
                  </TableCell>
                  <TableCell>
                    <p className="text-sm font-medium text-neutral-900">{t.item.name}</p>
                    <p className="font-mono text-xs text-neutral-500 tnum">
                      {t.item.code}
                      {t.item.quantity > 1 && <span className="ml-1 text-neutral-600">×{t.item.quantity}</span>}
                    </p>
                    {t.item.returnedQuantity > 0 && t.status === 'ACTIVE' && (
                      <p className="text-[10px] font-semibold text-blue-700">
                        {t.item.returnedQuantity} of {t.item.quantity} returned
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-neutral-700 tnum">
                    {new Date(t.expectedReturnAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <TxnBadge status={t.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    {t.status === 'ACTIVE' ? (
                      <Link to={`/returns/${t.transactionId}`} className="btn-primary inline-flex text-xs py-1.5 px-3">
                        Return
                      </Link>
                    ) : (
                      <Link to={`/borrow/${t.transactionId}`} className="btn-secondary inline-flex text-xs py-1.5 px-3">
                        View
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="mt-4 pt-3.5 border-t border-neutral-100 flex items-start gap-2 text-xs text-neutral-500">
          <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Returns are recorded per transaction and can be partial for an apparatus group; equipment is one piece at a time.</span>
        </div>
      </div>
    </div>
  );
}
