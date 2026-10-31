import type { Server } from 'http';
import mongoose from 'mongoose';
import { buildApp } from './app';
import { connectLocalMongo, disconnectMongo } from './config/database';
import { env } from './config/env';
import { migrations } from './migrations';
import { runMigrations } from './migrations/runner';
import { ApparatusCategoryService } from './services/ApparatusCategoryService';
import { configureSync, getSyncConfig, startSyncScheduler, stopSyncScheduler } from './sync/engine';
import { syncConfigFromEnv } from './sync/config';
import { ensureSyncMetadata } from './sync/metadataMigration';
import type { SyncConfig } from './sync/types';
import { logger } from './utils/logger';

export interface StartServerOptions {
  port?: number;
  host?: string;
  mongoUri?: string;
  sync?: Partial<SyncConfig>;
  desktopSecret?: string;
}

export interface RunningServer {
  host: string;
  port: number;
  desktopSecret: string | null;
  configure(next: Partial<SyncConfig>): void;
  stop(): Promise<void>;
}

// Shared by the standalone server and the Electron main process. The standalone
// entry adds signal handling; Electron owns lifecycle and passes the local
// mongod URI + encrypted cloud token in explicitly.
export async function startServer(options: StartServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? '0.0.0.0';
  const mongoUri = options.mongoUri ?? env.LOCAL_MONGODB_URI;

  await connectLocalMongo(mongoUri);

  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connected without a database handle');
  const schemaVersion = await runMigrations(db, migrations);
  logger.info({ schemaVersion }, 'Local database schema ready');

  await ensureSyncMetadata();

  const categories = await ApparatusCategoryService.ensureSeeded();
  if (categories.seeded) logger.info(`Seeded ${categories.count} apparatus categories`);
  if (categories.added && !categories.seeded) {
    logger.info(`Added ${categories.added} missing default apparatus categories`);
  }
  if (categories.retired) logger.info('Retired the legacy "Other" apparatus category');

  configureSync({ ...syncConfigFromEnv(), ...options.sync });

  const app = buildApp({ desktopSecret: options.desktopSecret });
  const server = await listen(app, options.port ?? env.PORT, host);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : options.port ?? env.PORT;

  startSyncScheduler();
  logger.info({ host, port }, 'LabTrack API listening');

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    stopSyncScheduler();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    await disconnectMongo();
  };

  return {
    host,
    port,
    desktopSecret: options.desktopSecret ?? null,
    configure(next) {
      stopSyncScheduler();
      configureSync(next);
      startSyncScheduler();
    },
    stop,
  };
}

export function currentSyncConfig(): SyncConfig {
  return getSyncConfig();
}

function listen(app: ReturnType<typeof buildApp>, port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => resolve(server));
    server.once('error', reject);
  });
}
