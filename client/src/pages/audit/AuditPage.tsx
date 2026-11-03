import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { auditApi } from '../../features/queries';
import { PageHeader } from '../../components/layout/shell';
import { Select } from '../../components/ui/controls';
import { TableSkeleton, ErrorBanner, EmptyState } from '../../components/ui/states';

// Read-only. Audit records can never be edited from the UI.
export function AuditPage() {
  const [action, setAction] = useState('');
  const q = useQuery({ queryKey: ['audit', { action }], queryFn: () => auditApi.list(action ? { action } : undefined) });
  return (
    <div>
      <PageHeader title="Audit logs" subtitle="Append-only record of important actions" />
      <div className="card mb-3 flex gap-2 p-3">
        <Select aria-label="Filter by action" value={action} onChange={(e) => setAction(e.target.value)} className="!w-56">
          <option value="">All actions</option>
          {['AUTH_LOGIN', 'AUTH_LOGIN_FAILED', 'BORROW_CREATE', 'RETURN_PROCESS', 'EQUIPMENT_CREATE', 'EQUIPMENT_ARCHIVE', 'QR_GENERATE', 'USER_CREATE', 'USER_DISABLE', 'SETTING_UPDATE', 'SYNC_RETRY', 'BACKUP_DOWNLOAD', 'BACKUP_RESTORE'].map((a) => <option key={a} value={a}>{a}</option>)}
        </Select>
      </div>
      {q.isPending ? <TableSkeleton cols={5} /> : q.isError ? <ErrorBanner message="Cannot load audit logs." onRetry={() => q.refetch()} /> :
      (q.data ?? []).length === 0 ? <EmptyState title="No audit records" body="No events match this filter yet." /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead><tr className="border-b border-slate-100"><th className="th">Date / time</th><th className="th">User</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Description</th></tr></thead>
            <tbody>
              {(q.data as any[]).map((a: any) => (
                <tr key={a.auditId} className="border-b border-slate-50 last:border-0">
                  <td className="td tnum">{new Date(a.timestamp).toLocaleString()}</td>
                  <td className="td tnum">{String(a.actorId).slice(0, 8)}…</td>
                  <td className="td font-mono text-xs">{a.action}</td>
                  <td className="td text-xs">{a.entityType}:{String(a.entityId).slice(0, 8)}…</td>
                  <td className="td text-xs text-slate-500">{a.metadata ? JSON.stringify(a.metadata).slice(0, 80) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
