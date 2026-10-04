import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsApi, backupApi, syncApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput } from '../../components/ui/controls';
import { TableSkeleton, ErrorBanner } from '../../components/ui/states';

export function SettingsPage() {
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();
  const [labName, setLabName] = useState('');
  const settings = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get });
  const backups = useQuery({ queryKey: ['backups'], queryFn: backupApi.list });
  const sync = useQuery({ queryKey: ['sync', 'status'], queryFn: syncApi.status });

  const saveLab = useMutation({
    mutationFn: () => settingsApi.update('laboratoryName', labName),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings'] }); push({ kind: 'success', title: 'Settings saved.' }); },
    onError: (e) => push({ kind: 'error', title: friendlyError(toError(e).code) }),
  });
  const backup = useMutation({
    mutationFn: backupApi.run,
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['backups'] }); push({ kind: 'success', title: 'Backup completed.', body: r.dir }); },
    onError: (e) => push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) }),
  });

  if (settings.isPending) return <TableSkeleton rows={4} cols={2} />;
  if (settings.isError) return <ErrorBanner message="Cannot load settings." onRetry={() => settings.refetch()} />;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Settings" subtitle="System configuration (admin only)" />
      <section className="card space-y-3 p-5" aria-label="General">
        <h2 className="font-bold">General</h2>
        <Field label="Laboratory name">
          <div className="flex gap-2">
            <TextInput value={labName} onChange={(e) => setLabName(e.target.value)} placeholder={String(settings.data?.laboratoryName ?? 'Science Laboratory')} />
            <Button onClick={() => saveLab.mutate()} disabled={saveLab.isPending || !labName}>{saveLab.isPending ? 'Saving…' : 'Save'}</Button>
          </div>
        </Field>
      </section>
      <section className="card space-y-2 p-5" aria-label="Synchronization">
        <h2 className="font-bold">Synchronization</h2>
        <p className="tnum text-sm text-slate-600">Cloud: {sync.data?.cloudConfigured ? 'configured' : 'not configured'} · Last sync: {sync.data?.lastSync ? new Date(sync.data.lastSync).toLocaleString() : 'never'}</p>
      </section>
      <section className="card space-y-2 p-5" aria-label="Backup">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Backup</h2>
          <Button variant="secondary" onClick={() => backup.mutate()} disabled={backup.isPending}>{backup.isPending ? 'Backing up…' : 'Run backup now'}</Button>
        </div>
        <ul className="text-sm text-slate-600">
          {(backups.data ?? []).map((b) => <li key={b.path} className="tnum border-b border-slate-50 py-1 font-mono text-xs">{b.name}</li>)}
          {(backups.data ?? []).length === 0 && <li className="text-sm text-slate-500">No backups yet.</li>}
        </ul>
      </section>
    </div>
  );
}
