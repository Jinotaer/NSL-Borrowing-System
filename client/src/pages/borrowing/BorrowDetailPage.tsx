import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { borrowingApi } from '../../features/queries';
import { electron } from '../../services/electron/bridge';
import { PageHeader } from '../../components/layout/shell';
import { TxnBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/controls';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter, DialogClose } from '../../components/ui/dialog';
import { TableSkeleton, ErrorBanner, EmptyState } from '../../components/ui/states';
import type { BorrowingItem } from '../../types';

export function BorrowDetailPage() {
  const { transactionId = '' } = useParams();
  const q = useQuery({ queryKey: ['txn', transactionId], queryFn: () => borrowingApi.get(transactionId) });
  const [selected, setSelected] = useState<BorrowingItem | null>(null);

  if (q.isPending) return <TableSkeleton />;
  if (q.isError || !q.data) return <ErrorBanner message="Transaction not found." />;
  const t = q.data;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Transaction ${t.transactionId.slice(0, 13)}…`} subtitle={`${t.borrower.fullName} · ${t.borrower.institutionalIdNumber}`} action={<Button variant="secondary" onClick={() => electron()?.print()}><Printer className="h-4 w-4" /> Print receipt</Button>} />
      <div className="card space-y-3 p-5 print:shadow-none">
        <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Status</span><TxnBadge status={t.status} /></div>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Borrowed</dt><dd className="tnum font-medium">{new Date(t.borrowedAt).toLocaleString()}</dd></div>
          <div><dt className="text-slate-500">Expected return</dt><dd className="tnum font-medium">{new Date(t.expectedReturnAt).toLocaleString()}</dd></div>
          <div><dt className="text-slate-500">Department</dt><dd className="font-medium">{t.borrower.department}</dd></div>
          <div><dt className="text-slate-500">Processed by</dt><dd className="tnum font-medium">{t.processedBy.slice(0, 8)}…</dd></div>
        </dl>
        <table className="w-full">
          <thead><tr className="border-b border-slate-100"><th className="th">Item</th><th className="th">Borrowed</th><th className="th">Returned</th><th className="th">Outstanding</th></tr></thead>
          <tbody>
            {t.items.map((i, n) => (
              <tr key={n} className="border-b border-slate-50 last:border-0">
                <td className="td">
                  <button
                    onClick={() => setSelected(i)}
                    className="font-medium text-lab-700 underline underline-offset-2 hover:text-lab-900"
                    aria-label={`View details for ${i.qrCode ?? i.equipmentId.slice(0, 8)}`}
                  >
                    {i.qrCode ?? i.equipmentId.slice(0, 8)}
                  </button>
                </td>
                <td className="td tnum">{i.quantity}</td>
                <td className="td tnum">{i.returnedQuantity}</td>
                <td className="td tnum font-semibold">{i.quantity - i.returnedQuantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {t.items.length === 0 && <EmptyState title="No items" />}
        <Link to="/returns" className="btn-primary mt-2 inline-flex">Process return</Link>
      </div>
      <Dialog open={selected !== null} onOpenChange={(v) => { if (!v) setSelected(null); }}>
        <DialogContent>
          <DialogHeader>
            <div>
              <DialogTitle>{selected?.qrCode ?? selected?.equipmentId.slice(0, 8)}</DialogTitle>
              <DialogDescription>Borrowed item details for this transaction.</DialogDescription>
            </div>
            <DialogClose onClose={() => setSelected(null)} />
          </DialogHeader>
          {selected && (
            <DialogBody>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-slate-500">Borrowed</dt><dd className="tnum font-medium">{selected.quantity}</dd></div>
                <div><dt className="text-slate-500">Returned</dt><dd className="tnum font-medium">{selected.returnedQuantity}</dd></div>
                <div><dt className="text-slate-500">Outstanding</dt><dd className="tnum font-semibold">{selected.quantity - selected.returnedQuantity}</dd></div>
                <div><dt className="text-slate-500">Condition before</dt><dd className="font-medium">{selected.conditionBefore[0] + selected.conditionBefore.slice(1).toLowerCase()}</dd></div>
                {selected.qrCode && <div><dt className="text-slate-500">QR code</dt><dd className="tnum font-medium">{selected.qrCode}</dd></div>}
                {selected.unitId && <div><dt className="text-slate-500">Unit</dt><dd className="tnum font-medium">{selected.unitId.slice(0, 8)}…</dd></div>}
                <div className="sm:col-span-2"><dt className="text-slate-500">Notes</dt><dd className="font-medium">{selected.notes || '—'}</dd></div>
              </dl>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>
            <Link to="/returns" className="btn-primary inline-flex">Process return</Link>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
