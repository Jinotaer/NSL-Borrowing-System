import type { Db } from 'mongodb';
import { SYNC_COLLECTIONS } from './collections';

export async function ensureRemoteIndexes(db: Db): Promise<void> {
  for (const collection of SYNC_COLLECTIONS) {
    await db.collection(collection).createIndex(
      { serverUpdatedAt: 1, _id: 1 },
      { name: 'sync_serverUpdatedAt_id' },
    );
  }
  await db
    .collection('sync_devices')
    .createIndex({ active: 1, name: 1 }, { name: 'sync_device_active_name' });
}
