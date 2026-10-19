import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { reportApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { TableSkeleton, ErrorBanner, EmptyState } from '../../components/ui/states';
import { TxnBadge } from '../../components/ui/Badge';

export function ReportsPage() {
  const [busy, setBusy] = useState(false);
  const push = useUiStore((s) => s.push);
  const summary = useQuery({ queryKey: ['reports', 'summary'], queryFn: reportApi.summary });
  const most = useQuery({ queryKey: ['reports', 'most-borrowed'], queryFn: reportApi.mostBorrowed });
  const overdue = useQuery({ queryKey: ['reports', 'overdue'], queryFn: reportApi.overdue });

  const exportExcel = async () => {
    setBusy(true);
    push({ kind: 'info', title: 'Generating report…' });
    try {
      // Backend builds the workbook from stored records; renderer only downloads
      // the blob (same path in browser dev and the Electron shell).
      const blob = await reportApi.downloadHistory();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'labtrack-borrowing-history.xlsx';
      a.click();
      URL.revokeObjectURL(url);
      push({ kind: 'success', title: 'Report generated successfully.' });
    } catch (e) {
      push({ kind: 'error', title: 'Report failed.', body: toError(e).message });
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title="Reports" subtitle="Generated from stored records" action={<Button onClick={exportExcel} disabled={busy}><Download className="h-4 w-4" /> {busy ? 'Generating…' : 'Export Excel'}</Button>} />
      {summary.isPending ? <TableSkeleton /> : summary.isError ? <ErrorBanner message="Cannot load reports." onRetry={() => summary.refetch()} /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="card p-4"><p className="tnum text-2xl font-bold">{summary.data?.totalEquipment}</p><p className="text-sm text-slate-500">Equipment entries</p></div>
          <div className="card p-4"><p className="tnum text-2xl font-bold">{summary.data?.totalApparatus}</p><p className="text-sm text-slate-500">Apparatus registered</p></div>
          <div className="card p-4"><p className="tnum text-2xl font-bold">{summary.data?.activeTransactions}</p><p className="text-sm text-slate-500">Active transactions</p></div>
          <div className="card p-4"><p className={`tnum text-2xl font-bold ${(summary.data?.overdueTransactions ?? 0) > 0 ? 'text-red-700' : ''}`}>{summary.data?.overdueTransactions}</p><p className="text-sm text-slate-500">Overdue</p></div>
        </div>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="card p-4" aria-label="Most borrowed">
          <h2 className="font-bold">Most borrowed</h2>
          {most.isPending ? <TableSkeleton rows={4} cols={2} /> : (most.data ?? []).length === 0 ? <EmptyState title="No borrowing data yet" /> : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {most.data!.map((m: any) => (
                <li key={m.itemId} className="tnum flex justify-between gap-2 py-1.5">
                  <span className="truncate">
                    {m.name ?? 'Unknown equipment'}
                    {m.code && <span className="ml-1.5 font-mono text-xs text-slate-500">{m.code}</span>}
                  </span>
                  <span className="shrink-0 text-slate-600">{m.timesBorrowed} transactions · {m.totalQty} items</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-4" aria-label="Overdue">
          <h2 className="font-bold">Overdue</h2>
          {overdue.isPending ? <TableSkeleton rows={4} cols={3} /> : (overdue.data ?? []).length === 0 ? <EmptyState title="Nothing overdue" body="All outstanding items are within their expected return dates." /> : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {overdue.data!.map((t) => (
                <li key={t.transactionId} className="flex items-center justify-between gap-2 py-1.5">
                  <span><strong>{t.borrower.fullName}</strong> <span className="tnum text-xs text-slate-500">due {new Date(t.expectedReturnAt).toLocaleDateString()}</span></span>
                  <TxnBadge status={t.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
