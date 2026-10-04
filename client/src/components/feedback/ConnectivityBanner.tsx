import { useSyncStatus } from '../../hooks/useSyncStatus';
import { Wifi, WifiOff } from 'lucide-react';

// Two independent facts, never one blended "Server Error":
// LOCAL SYSTEM (Express reachable?) vs CLOUD SYNC (Atlas queue state?).
export function ConnectivityBanner() {
  const { data, isError } = useSyncStatus();
  const localOk = !isError; // query error ⇒ local API unreachable
  if (localOk && data && data.pending === 0 && data.failed === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-slate-200 bg-white px-6 py-2 text-xs font-medium" role="status">
      <span className="inline-flex items-center gap-1.5">
        {localOk ? <Wifi className="h-4 w-4 text-green-700" /> : <WifiOff className="h-4 w-4 text-red-700" />}
        LOCAL SYSTEM <strong>{localOk ? '● Operational' : '● Unreachable'}</strong>
      </span>
      {localOk && data && (
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          CLOUD SYNC
          <strong className={data.pending + data.failed > 0 ? 'text-amber-700' : 'text-green-700'}>
            {data.cloudConfigured ? (data.pending + data.failed > 0 ? `○ ${data.pending} pending · ${data.failed} failed — saved locally, will resume` : '● Up to date') : '○ Not configured — local mode'}
          </strong>
        </span>
      )}
    </div>
  );
}
