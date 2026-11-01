import { env } from '../config/env';
import type { SyncConfig } from './types';

export function syncConfigFromEnv(): SyncConfig {
  return {
    enabled: env.SYNC_ENABLED,
    url: (process.env.CLOUD_SYNC_URL || env.CLOUD_API_URL || '').trim(),
    token: (process.env.CLOUD_SYNC_TOKEN || env.CLOUD_API_KEY || '').trim(),
    atlasUri: (process.env.ATLAS_MONGODB_URI || env.ATLAS_MONGODB_URI || '').trim(),
    intervalMs: Math.max(5_000, (env.SYNC_INTERVAL_SECONDS || 60) * 1000),
    batchSize: Math.min(500, Math.max(1, env.SYNC_BATCH_SIZE || 500)),
    requestTimeoutMs: Math.max(1_000, env.SYNC_REQUEST_TIMEOUT_MS || 20_000),
    backupEnabled: env.SYNC_BACKUP_ENABLED,
  };
}
