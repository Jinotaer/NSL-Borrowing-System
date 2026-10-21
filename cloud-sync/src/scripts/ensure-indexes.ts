import { closeDatabase, connectDatabase } from '../db';
import { ensureRemoteIndexes } from '../indexes';

async function main(): Promise<void> {
  const db = await connectDatabase();
  await ensureRemoteIndexes(db);
  // eslint-disable-next-line no-console
  console.log('Cloud sync indexes ensured');
  await closeDatabase();
}

main().catch(async (error) => {
  // eslint-disable-next-line no-console
  console.error('Index setup failed', error);
  await closeDatabase().catch(() => {});
  process.exit(1);
});
