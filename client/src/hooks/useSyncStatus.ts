import { useQuery } from '@tanstack/react-query';
import { syncApi } from '../services/api/endpoints';

// Sync Center and the status bar share one polled source. Ten seconds is a
// display refresh, not a sync trigger: the server's scheduler owns the actual
// cadence and the status query is cheap (indexed dirty counts).
export function useSyncStatus() {
  return useQuery({
    queryKey: ['sync', 'status'],
    queryFn: syncApi.status,
    refetchInterval: 10_000,
    retry: 1,
  });
}
