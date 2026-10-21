import { buildCloudApp } from './app';
import { config } from './config';
import { closeDatabase, connectDatabase } from './db';
import { ensureRemoteIndexes } from './indexes';

async function main(): Promise<void> {
  const db = await connectDatabase();
  await ensureRemoteIndexes(db);

  const app = buildCloudApp();
  const server = app.listen(config.PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`LabTrack cloud sync listening on :${config.PORT}`);
  });

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    // eslint-disable-next-line no-console
    console.log(`Cloud sync shutting down (${signal})`);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Cloud sync boot failed', error);
  process.exit(1);
});
