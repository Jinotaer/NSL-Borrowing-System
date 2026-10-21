import { startServer, type RunningServer } from './runtime';
import { env } from './config/env';
import { logger } from './utils/logger';

async function main(): Promise<void> {
  const running = await startServer({ port: env.PORT });
  installSignalHandlers(running);
}

function installSignalHandlers(running: RunningServer): void {
  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down gracefully');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    try {
      await running.stop();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Graceful shutdown failed');
      process.exit(1);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

if (require.main === module) {
  main().catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Fatal boot error', error);
    process.exit(1);
  });
}
