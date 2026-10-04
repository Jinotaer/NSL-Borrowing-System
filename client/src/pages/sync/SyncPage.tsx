import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { syncApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { TableSkeleton, ErrorBanner, EmptyState } from '../../components/ui/states';

// Friendly offline language: local work is safe; cloud resumes on its own.
export function SyncPage() {
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['sync', 'status'], queryFn: syncApi.status, refetchInterval: 15000 });
  const retry = useMutation({
    mutationFn: syncApi.retry,
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['sync'] }); push({ kind: 'success', title: `${r.requeued} operation(s) requeued.` }); },
    onError: (e) => push({ kind: 'error', title: toError(e).message }),
  });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Sync Center" subtitle="Local-to-cloud synchronization" action={<Button variant="secondary" onClick={() => retry.mutate()} disabled={retry.isPending}><RefreshCw className="h-4 w-4" /> {retry.isPending ? 'Retrying…' : 'Retry failed'}</Button>} />
      {status.isPending ? <TableSkeleton rows={3} cols={4} /> : status.isError ? (
        <div className="card p-8 text-center">
          <p className="text-lg font-bold text-ink">● Offline</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">Your transactions are being saved locally. Cloud synchronization will resume when internet access returns.</p>
          <Button variant="secondary" className="mt-4" onClick={() => status.refetch()}>Check again</Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-4"><p className="text-sm text-slate-500">Cloud status</p><p className="font-bold text-ink">{status.data?.cloudConfigured ? '● Online' : '○ Not configured'}</p></div>
            <div className="card p-4"><p className="text-sm text-slate-500">Last sync</p><p className="tnum font-bold text-ink">{status.data?.lastSync ? new Date(status.data.lastSync).toLocaleString() : '—'}</p></div>
            <div className="card p-4"><p className="text-sm text-slate-500">Pending</p><p className="tnum text-2xl font-bold text-amber-700">{status.data?.pending}</p></div>
            <div className="card p-4"><p className="text-sm text-slate-500">Failed</p><p className={`tnum text-2xl font-bold ${(status.data?.failed ?? 0) > 0 ? 'text-red-700' : ''}`}>{status.data?.failed}</p></div>
          </div>
          {(status.data?.pending ?? 0) + (status.data?.failed ?? 0) === 0 ? (
            <div className="mt-4"><EmptyState title="Everything is synchronized" body="No pending or failed cloud operations." /></div>
          ) : (
            <p className="mt-4 rounded-card bg-blue-50 px-4 py-3 text-sm text-blue-900">Your transactions are safe on this computer. The queue below retries automatically with backoff — no action needed unless an operation shows a lasting error.</p>
          )}
          {status.isError && <div className="mt-4"><ErrorBanner message="Sync status unavailable." /></div>}
        </>
      )}
    </div>
  );
}
