import type { ReactNode } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import type { useSyncStatus } from '../../hooks/useSyncStatus';

export function cloudState(
  data: ReturnType<typeof useSyncStatus>['data'],
  localOk: boolean,
): { label: string; className: string; icon: ReactNode } {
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
