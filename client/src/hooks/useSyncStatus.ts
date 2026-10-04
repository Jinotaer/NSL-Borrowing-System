import { useQuery } from '@tanstack/react-query';
import { syncApi } from '../services/api/endpoints';

// Sync Center + TopBar share one polled source (30s, same as server worker).
export function useSyncStatus() {
  return useQuery({
    queryKey: ['sync', 'status'],
    queryFn: syncApi.status,
    refetchInterval: 30000,
    retry: 1,
  });
}
