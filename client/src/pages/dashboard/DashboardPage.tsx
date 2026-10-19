import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { borrowingApi, inventoryApi, reportApi } from '../../features/queries';
import { PageHeader } from '../../components/layout/shell';
import { TxnBadge } from '../../components/ui/Badge';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';

function Stat({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className="card p-4">
      <p className={`tnum text-2xl font-bold ${tone}`}>{value}</p>
      <p className="text-sm text-slate-500">{label}</p>
    </div>
  );
}

export function DashboardPage() {
  const overview = useQuery({ queryKey: ['inventory', 'overview'], queryFn: inventoryApi.overview, refetchInterval: 60000 });
  const summary = useQuery({ queryKey: ['reports', 'summary'], queryFn: reportApi.summary });
  const active = useQuery({ queryKey: ['txns', 'active'], queryFn: borrowingApi.active });

  if (overview.isPending || summary.isPending) return <TableSkeleton rows={6} cols={3} />;
  if (overview.isError) return <ErrorBanner message="Cannot reach the local LabTrack service. Borrowing still works once it is running." onRetry={() => overview.refetch()} />;

  const overdue = summary.data?.overdueTransactions ?? 0;
  const recent = (active.data ?? []).slice(0, 8);

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Laboratory operations at a glance" action={<Link to="/borrow" className="btn-primary">New borrowing</Link>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Equipment entries" value={overview.data?.totalEquipment ?? 0} tone="text-ink" />
        <Stat label="Apparatus registered" value={overview.data?.totalApparatus ?? 0} tone="text-ink" />
        <Stat label="Items out on loan" value={overview.data?.borrowedItems ?? 0} tone="text-lab-700" />
        <Stat label="Overdue" value={overdue} tone={overdue > 0 ? 'text-red-700' : 'text-ink'} />
      </div>
      {overdue > 0 && (
        <div role="alert" className="mt-3 rounded-card bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Link to="/reports" className="font-semibold underline">{overdue} overdue transaction{overdue === 1 ? '' : 's'}</Link> need follow-up.
        </div>
      )}
      <h2 className="mb-2 mt-6 text-base font-bold text-ink">Recent transactions</h2>
      {active.isPending ? <TableSkeleton /> : recent.length === 0 ? (
        <EmptyState title="No active borrowings" body="There are currently no equipment items being borrowed." action={<Link to="/borrow" className="btn-primary mt-2">New borrowing</Link>} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead><tr className="border-b border-slate-100"><th className="th">Transaction</th><th className="th">Borrower</th><th className="th">Items</th><th className="th">Due</th><th className="th">Status</th></tr></thead>
            <tbody>
              {recent.map((t) => (
                <tr key={t.transactionId} className="border-b border-slate-50 last:border-0 hover:bg-slate-50">
                  <td className="td tnum"><Link to={`/borrow/${t.transactionId}`} className="font-semibold text-lab-700 underline">{t.transactionId.slice(0, 8)}…</Link></td>
                  <td className="td">{t.borrower.fullName}</td>
                  <td className="td tnum">{t.items.length}</td>
                  <td className="td tnum">{new Date(t.expectedReturnAt).toLocaleDateString()}</td>
                  <td className="td"><TxnBadge status={t.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
