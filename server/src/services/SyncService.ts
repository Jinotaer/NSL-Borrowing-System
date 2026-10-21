import {
  configureSync,
  getSyncConfig,
  getSyncStatus,
  startSyncScheduler,
  stopSyncScheduler,
  syncNow,
} from '../sync/engine';
import type { SyncConfig } from '../sync/types';

export interface ConfigureSyncInput {
  url?: string;
  token?: string;
  enabled?: boolean;
  intervalMs?: number;
}

// Public facade used by controllers, the Electron runtime and the legacy jobs
// module. The engine owns the wire protocol; this file only validates operator
// input and exposes the scheduler lifecycle.
export const SyncService = {
  status() {
    return getSyncStatus();
  },

  now() {
    return syncNow('manual');
  },

  // Kept as an alias for the existing background jobs module and any old
  // integration that still calls tick().
  tick() {
    return syncNow('scheduled');
  },

  retry() {
    return syncNow('manual');
  },

  configure(input: ConfigureSyncInput) {
    const next: Partial<SyncConfig> = {};
    if (input.url !== undefined) {
      const url = input.url.trim();
      if (url) {
        let parsed: URL;
        try {
          parsed = new URL(url);
        } catch {
          throw new Error('Cloud sync URL is not a valid URL');
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('Cloud sync URL must use http or https');
        }
        next.url = url.replace(/\/+$/, '');
      } else {
        next.url = '';
      }
    }
    if (input.token !== undefined) next.token = input.token.trim();
    if (input.enabled !== undefined) next.enabled = input.enabled;
    if (input.intervalMs !== undefined) next.intervalMs = input.intervalMs;
    configureSync(next);
    const config = getSyncConfig();
    return {
      configured: Boolean(config.url && config.token),
      enabled: config.enabled,
      intervalMs: config.intervalMs,
    };
  },

  start() {
    startSyncScheduler();
  },

  stop() {
    stopSyncScheduler();
  },
};
