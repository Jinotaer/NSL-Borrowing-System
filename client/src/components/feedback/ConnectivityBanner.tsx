import { AlertTriangle, Cloud, CloudOff, Loader2, Wifi, WifiOff } from 'lucide-react';
import { useSyncStatus } from '../../hooks/useSyncStatus';

// One honest status bar. LOCAL SERVICE and CLOUD SYNC are independent facts:
// a rejected sync request is not a dead local API, and an offline cloud is not
// a reason to stop working. The bar never hides an error behind a green dot.
export function ConnectivityBanner() {
  const { data, isError, error, isPending } = useSyncStatus();
  const statusCode = (error as { response?: { status?: number } } | null)?.response?.status;
  const localOk = !isError || Boolean(statusCode);

  if (isPending) {
    return (
      <div className="flex h-8 items-center gap-2 border-b border-slate-200 bg-white px-4 text-xs text-slate-500" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        Checking local service…
      </div>
    );
  }

  const cloud = cloudState(data, localOk);

  return (
    <div
      className="flex min-h-8 flex-wrap items-center gap-x-5 gap-y-1 border-b border-slate-200 bg-white px-4 py-1.5 text-xs font-medium"
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-1.5">
        {localOk ? <Wifi className="h-3.5 w-3.5 text-emerald-700" aria-hidden /> : <WifiOff className="h-3.5 w-3.5 text-red-700" aria-hidden />}
        <span className="text-slate-500">LOCAL SERVICE</span>
        <strong className={localOk ? 'text-emerald-800' : 'text-red-800'}>
          {localOk ? 'Operational' : 'Unreachable'}
        </strong>
      </span>

      <span className="inline-flex items-center gap-1.5">
        {cloud.icon}
        <span className="text-slate-500">CLOUD SYNC</span>
        <strong className={cloud.className}>{cloud.label}</strong>
      </span>

      {data && (
        <>
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="text-slate-500">PENDING</span>
            <strong className={data.pending > 0 ? 'text-amber-800' : 'text-slate-800'}>{data.pending}</strong>
          </span>
          <span className="text-slate-500">
            Last sync <strong className="font-semibold text-slate-700">{data.lastSync ? relativeTime(data.lastSync) : 'never'}</strong>
          </span>
          {data.syncing && (
            <span className="inline-flex items-center gap-1 text-lab-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              {phaseText(data.phase)}
            </span>
          )}
          {data.lastError && (
            <span className="inline-flex min-w-0 items-center gap-1 text-amber-800" title={data.lastError}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{truncate(data.lastError, 80)}</span>
            </span>
          )}
        </>
      )}
    </div>
  );
}

function cloudState(
  data: ReturnType<typeof useSyncStatus>['data'],
  localOk: boolean,
): { label: string; className: string; icon: React.ReactNode } {
  if (!localOk) {
    return {
      label: 'Unknown',
      className: 'text-slate-600',
      icon: <CloudOff className="h-3.5 w-3.5 text-slate-500" aria-hidden />,
    };
  }
  if (!data?.configured) {
    return {
      label: 'Not configured',
      className: 'text-slate-600',
      icon: <CloudOff className="h-3.5 w-3.5 text-slate-500" aria-hidden />,
    };
  }
  if (!data.enabled) {
    return {
      label: 'Paused',
      className: 'text-slate-700',
      icon: <CloudOff className="h-3.5 w-3.5 text-slate-500" aria-hidden />,
    };
  }
  if (data.online) {
    return {
      label: data.syncing ? 'Syncing' : 'Online',
      className: 'text-emerald-800',
      icon: <Cloud className="h-3.5 w-3.5 text-emerald-700" aria-hidden />,
    };
  }
  return {
    label: 'Offline',
    className: 'text-amber-800',
    icon: <CloudOff className="h-3.5 w-3.5 text-amber-700" aria-hidden />,
  };
}

function phaseText(phase: string): string {
  switch (phase) {
    case 'CONNECTING': return 'connecting';
    case 'PUSHING': return 'uploading';
    case 'PULLING': return 'downloading';
    default: return 'syncing';
  }
}

function relativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
