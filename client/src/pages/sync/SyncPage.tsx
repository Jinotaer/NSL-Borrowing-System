import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, CheckCircle2, Cloud, CloudOff, Database, Loader2,
  RefreshCw, Save, ShieldCheck, Trash2,
} from 'lucide-react';
import { syncApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { useUiStore } from '../../stores/uiStore';
import { useAuthStore } from '../../stores/authStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput } from '../../components/ui/controls';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';
import { TableSkeleton, ErrorBanner } from '../../components/ui/states';

// Sync Center is deliberately read-only for STAFF: they can see whether local
// work is safe and what is waiting, but only an ADMIN can start a cycle or point
// the device at a different cloud.
export function SyncPage() {
  const push = useUiStore((s) => s.push);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const qc = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';
  const bridge = typeof window !== 'undefined' ? window.labtrack : undefined;

  const [atlasUri, setAtlasUri] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);

  const status = useQuery({
    queryKey: ['sync', 'status'],
    queryFn: syncApi.status,
    refetchInterval: 10_000,
    retry: 1,
  });

  const appInfo = useQuery({
    queryKey: ['app', 'info'],
    queryFn: () => bridge!.app.info(),
    enabled: Boolean(bridge),
    staleTime: 60_000,
    retry: 0,
  });

  useEffect(() => {
    if (appInfo.data?.cloud && typeof appInfo.data.cloud.enabled === 'boolean') {
      setEnabled(appInfo.data.cloud.enabled);
    }
  }, [appInfo.data?.cloud]);

  const runSync = useMutation({
    mutationFn: syncApi.now,
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['sync'] });
      if (result.lastError) {
        push({ kind: 'error', title: 'Sync did not finish', body: result.lastError });
      } else {
        push({
          kind: 'success',
          title: 'Sync finished',
          body: result.pending > 0 ? `${result.pending} local change(s) still queued.` : 'Everything is in sync.',
        });
      }
    },
    onError: (error) => push({ kind: 'error', title: toError(error).message }),
  });

  const restore = useMutation({
    mutationFn: syncApi.restore,
    onSuccess: async (result) => {
      const total = Object.values(result.restored).reduce((sum, count) => sum + count, 0);
      setConfirmRestore(false);
      qc.clear();
      push({
        kind: 'success',
        title: 'Restored from Atlas',
        body: `${total} document(s) recovered. Sign in with the account from the backup.`,
      });
      await logout();
    },
    onError: (error) => {
      setConfirmRestore(false);
      push({ kind: 'error', title: 'Restore failed', body: toError(error).message });
    },
  });

  const configure = useMutation({
    mutationFn: async () => {
      if (!bridge) throw new Error('Atlas settings can only be changed in the desktop app.');
      const nextUri = atlasUri.trim();
      const saved = await bridge.sync.configure({ atlasUri: nextUri, enabled });
      // The desktop keeps the encrypted copy; this also applies it to the live
      // local server when Electron is running against an external dev server.
      await syncApi.configure({ ...(nextUri ? { atlasUri: nextUri } : {}), enabled });
      return saved;
    },
    onSuccess: () => {
      setAtlasUri('');
      qc.invalidateQueries({ queryKey: ['sync'] });
      qc.invalidateQueries({ queryKey: ['app', 'info'] });
      push({ kind: 'success', title: 'Atlas connection saved.' });
    },
    onError: (error) => push({ kind: 'error', title: toError(error).message }),
  });

  const clearToken = useMutation({
    mutationFn: async () => {
      if (!bridge) throw new Error('Atlas settings can only be changed in the desktop app.');
      const summary = await bridge.sync.clearToken();
      await syncApi.configure({ atlasUri: '', enabled: false });
      return summary;
    },
    onSuccess: () => {
      setAtlasUri('');
      setConfirmClear(false);
      qc.invalidateQueries({ queryKey: ['sync'] });
      qc.invalidateQueries({ queryKey: ['app', 'info'] });
      push({ kind: 'success', title: 'Atlas connection removed.' });
    },
    onError: (error) => push({ kind: 'error', title: toError(error).message }),
  });

  if (status.isPending) return <TableSkeleton rows={5} cols={3} />;
  if (status.isError) {
    return (
      <ErrorBanner
        message="Cannot reach the local LabTrack service. Local data is still on this machine."
        onRetry={() => status.refetch()}
      />
    );
  }

  const data = status.data;
  const queue = data.pendingByCollection.filter((entry) => entry.pending > 0);
  const connected = data.online && data.configured && data.enabled;
  const phaseLabel = phaseText(data.phase);
  const canSave = Boolean(atlasUri.trim()) || data.configured;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sync Center"
        subtitle="Local work is always saved first. The Atlas backup runs in the background, never as a gate."
        action={
          isAdmin ? (
            <Button onClick={() => runSync.mutate()} disabled={runSync.isPending || data.syncing || !data.configured}>
              {runSync.isPending || data.syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {runSync.isPending || data.syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          ) : (
            <span className="text-xs text-slate-500">Ask an administrator to start a sync.</span>
          )
        }
      />

      {data.lastError && (
        <div role="alert" className="flex gap-3 rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">The last Atlas attempt did not finish.</p>
            <p className="mt-1">{data.lastError}</p>
            {data.lastErrorAt && <p className="mt-1 text-xs text-amber-800">Recorded {fullTime(data.lastErrorAt)}</p>}
          </div>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Sync summary">
        <StatusCard
          icon={connected ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
          label="Atlas backup"
          value={!data.configured ? 'Not connected' : !data.enabled ? 'Paused' : connected ? 'Online' : 'Offline'}
          tone={connected ? 'good' : data.configured ? 'warn' : 'neutral'}
          detail={data.cloudUrl || 'No Atlas connection saved'}
        />
        <StatusCard
          icon={data.syncing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Database className="h-5 w-5" />}
          label="Pending changes"
          value={String(data.pending)}
          tone={data.pending > 0 ? 'warn' : 'good'}
          detail={data.pending === 0 ? 'All local writes are uploaded' : 'Waiting for the next sync cycle'}
        />
        <StatusCard
          icon={<CheckCircle2 className="h-5 w-5" />}
          label="Last successful sync"
          value={data.lastSync ? relativeTime(data.lastSync) : 'Never'}
          tone={data.lastSync ? 'good' : 'neutral'}
          detail={data.lastSync ? fullTime(data.lastSync) : 'No completed cycle yet'}
        />
        <StatusCard
          icon={<ShieldCheck className="h-5 w-5" />}
          label="Conflicts observed"
          value={String(data.conflicts)}
          tone={data.conflicts > 0 ? 'warn' : 'neutral'}
          detail="Newer edit wins; local changes are never discarded silently"
        />
      </section>

      <section className="card p-5" aria-label="Runtime detail">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold">Runtime</h2>
            <p className="text-sm text-slate-500">Background cycles run every {Math.round(data.intervalMs / 1000)} seconds after a real connection is available.</p>
          </div>
          <Badge variant={data.syncing ? 'info' : data.phase === 'ERROR' ? 'warning' : 'secondary'}>
            {phaseLabel}
          </Badge>
        </div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Batch size" value={`${data.batchSize} documents`} />
          <Detail label="Last attempt" value={data.lastAttempt ? fullTime(data.lastAttempt) : 'Never'} />
          <Detail label="Last push" value={data.lastPushAt ? relativeTime(data.lastPushAt) : 'Never'} />
          <Detail label="Last pull" value={data.lastPullAt ? relativeTime(data.lastPullAt) : 'Never'} />
        </dl>
      </section>

      <section className="card overflow-hidden" aria-label="Pending changes by collection">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-bold">Local outbox</h2>
          <p className="text-sm text-slate-500">Each collection is pushed independently. Accounts, audit history, semesters, settings and code counters are included so a new computer can be rebuilt from Atlas.</p>
        </div>
        {queue.length === 0 ? (
          <div className="flex items-center gap-2 px-5 py-8 text-sm text-slate-600">
            <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden />
            Nothing is waiting to upload.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th text-left">Collection</th>
                <th className="th text-right">Pending documents</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((entry) => (
                <tr key={entry.collection}>
                  <td className="td font-mono text-xs">{entry.collection}</td>
                  <td className="td tnum text-right">{entry.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {isAdmin && bridge && (
        <section className="card p-5" aria-label="Atlas backup settings">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-bold">Atlas backup</h2>
              <p className="text-sm text-slate-500">
                Backs up this computer's data to your laboratory's MongoDB Atlas database.
                Ask your LabTrack administrator for the connection string — it is stored encrypted on this computer and only entered once.
                It grants full read/write access to the database, so keep it private.
              </p>
            </div>
            <Badge variant={data.configured ? 'success' : 'outline'}>
              {data.configured ? 'Connected' : 'Not connected'}
            </Badge>
          </div>

          <div className="mt-4 grid gap-4">
            <Field
              label="Atlas connection string"
              hint={data.configured ? 'Leave blank to keep the saved connection string.' : 'Paste the full string, including the database name (…/lab-borrowing-system).'}
            >
              <TextInput
                type="password"
                value={atlasUri}
                onChange={(event) => setAtlasUri(event.target.value)}
                placeholder={data.configured ? '•••••••• (saved)' : 'mongodb+srv://…'}
                autoComplete="new-password"
                spellCheck={false}
              />
            </Field>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-lab-700 focus:ring-lab-600"
              />
              Keep this computer backed up to Atlas automatically
            </label>
            <div className="ml-auto flex flex-wrap gap-2">
              {data.configured && (
                <Button variant="secondary" onClick={() => setConfirmClear(true)} disabled={clearToken.isPending}>
                  <Trash2 className="h-4 w-4" /> Remove connection
                </Button>
              )}
              <Button onClick={() => configure.mutate()} disabled={configure.isPending || !canSave}>
                {configure.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {configure.isPending ? 'Saving…' : 'Save connection'}
              </Button>
            </div>
          </div>

          {data.configured && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div>
                <p className="text-sm font-semibold text-ink">Restore from Atlas</p>
                <p className="text-xs text-slate-500">
                  Rebuild a damaged or new computer from the Atlas copy. This replaces everything local and signs you out.
                </p>
              </div>
              <Button variant="secondary" onClick={() => setConfirmRestore(true)} disabled={restore.isPending || data.syncing}>
                {restore.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
                {restore.isPending ? 'Restoring…' : 'Restore from Atlas'}
              </Button>
            </div>
          )}

          {appInfo.data?.warning && (
            <p role="alert" className="mt-3 rounded-card bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {appInfo.data.warning}
            </p>
          )}
        </section>
      )}

      {confirmRestore && (
        <ConfirmDialog
          title="Restore this computer from Atlas?"
          body="Everything on this computer is replaced with the Atlas backup: accounts, audit history, inventory, semesters, settings and code counters. Use it on a damaged or newly installed PC. You will be signed out when it finishes."
          confirmLabel="Restore and sign out"
          danger
          busy={restore.isPending}
          onCancel={() => setConfirmRestore(false)}
          onConfirm={() => restore.mutate()}
        />
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Remove the Atlas connection?"
          body="Automatic backup will stop on this computer until the connection string is saved again. Your local data is not deleted."
          confirmLabel="Remove connection"
          danger
          busy={clearToken.isPending}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => clearToken.mutate()}
        />
      )}
    </div>
  );
}

function StatusCard({
  icon, label, value, detail, tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  tone: 'good' | 'warn' | 'neutral';
}) {
  const iconClass = tone === 'good' ? 'text-emerald-700' : tone === 'warn' ? 'text-amber-700' : 'text-slate-500';
  return (
    <div className="card p-4">
      <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wide ${iconClass}`}>
        {icon}
        {label}
      </div>
      <p className="mt-2 text-xl font-bold text-ink">{value}</p>
      <p className="mt-1 truncate text-xs text-slate-500" title={detail}>{detail}</p>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{value}</dd>
    </div>
  );
}

function phaseText(phase: string): string {
  switch (phase) {
    case 'CONNECTING': return 'Checking connection';
    case 'PUSHING': return 'Pushing local changes';
    case 'PULLING': return 'Pulling remote changes';
    case 'BACKING_UP': return 'Backing up users and audit logs';
    case 'DONE': return 'Last cycle complete';
    case 'ERROR': return 'Needs attention';
    case 'DISABLED': return 'Paused';
    case 'NOT_CONFIGURED': return 'Not configured';
    default: return 'Idle';
  }
}

function relativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function fullTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}
