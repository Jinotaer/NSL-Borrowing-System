import { SyncService } from '../services/SyncService';
import { BackupService } from '../services/BackupService';
import { logger } from '../utils/logger';

// Interval jobs started from server.ts. Sync job is the offline-first engine:
// persisted queue → survives app/Mongo restarts; backoff on failure.
export function startSyncJob(intervalSeconds: number) {
  return setInterval(async () => {
    try {
      const r = await SyncService.tick();
      if ((r as any).processed) logger.info(r, 'Sync job tick');
    } catch (err) {
      logger.error({ err }, 'Sync job failed');
    }
  }, intervalSeconds * 1000);
}

export async function runScheduledBackup() {
  return BackupService.runBackup('scheduler');
}
