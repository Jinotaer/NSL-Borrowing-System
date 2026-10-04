import { buildApp } from './app';
import { connectLocalMongo, disconnectMongo } from './config/database';
import { env } from './config/env';
import { logger } from './utils/logger';
import { SyncService } from './services/SyncService';

async function main() {
  await connectLocalMongo();
  const app = buildApp();
  const server = app.listen(env.PORT, () => {
    logger.info(`LabTrack API listening on :${env.PORT} (${env.NODE_ENV})`);
  });

  // Background sync worker: picks up PENDING ops every N seconds.
  // Survives restarts — queue is persisted in Mongo, not in memory.
  const interval = setInterval(async () => {
    try {
      const r = await SyncService.tick();
      if ((r as any).processed) logger.info(r, 'Sync tick');
    } catch (err) {
      logger.error({ err }, 'Sync tick failed');
    }
  }, env.SYNC_INTERVAL_SECONDS * 1000);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    clearInterval(interval);
    server.close(async () => {
      await disconnectMongo();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal boot error', err);
  process.exit(1);
});
