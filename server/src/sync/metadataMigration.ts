import mongoose from 'mongoose';
import { newId } from '../utils/ids';
import { logger } from '../utils/logger';
import { SYNC_COLLECTIONS } from './collections';

// Runs before the scheduler starts. Existing installations predate the sync
// fields, so every document is walked once, given a stable UUID and marked dirty
// so the first sync uploads the whole operational data set. The query only
// touches documents that are actually missing metadata; a normal boot is eight
// covered count queries, not a full collection scan per collection.
export async function ensureSyncMetadata(): Promise<{ backfilled: number }> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected; cannot prepare sync metadata');

  let backfilled = 0;

  for (const entry of SYNC_COLLECTIONS) {
    const collection = db.collection(entry.name);

    await collection.createIndex(
      { syncId: 1 },
      { unique: true, name: 'syncId_1', partialFilterExpression: { syncId: { $exists: true } } },
    );
    await collection.createIndex(
      { dirty: 1 },
      { name: 'dirty_1', partialFilterExpression: { dirty: true } },
    );
    await collection.createIndex(
      { syncUpdatedAt: 1, syncId: 1 },
      { name: 'sync_updatedAt_syncId_1' },
    );

    const missing = collection.find({
      $or: [
        { syncId: { $exists: false } },
        { syncId: null },
        { syncUpdatedAt: { $exists: false } },
        { dirty: { $exists: false } },
        { deleted: { $exists: false } },
      ],
    });

    const operations: Array<{
      updateOne: {
        filter: Record<string, unknown>;
        update: { $set: Record<string, unknown> };
      };
    }> = [];

    for await (const doc of missing) {
      const raw = doc as Record<string, unknown>;
      const stamp = timestampOf(raw);
      operations.push({
        updateOne: {
          filter: { _id: raw._id as never },
          update: {
            $set: {
              syncId: typeof raw.syncId === 'string' && raw.syncId ? raw.syncId : newId(),
              syncUpdatedAt: stamp,
              dirty: true,
              deleted: raw.deleted === true,
            },
          },
        },
      });

      if (operations.length === 500) {
        const result = await collection.bulkWrite(operations, { ordered: false });
        backfilled += result.modifiedCount + result.upsertedCount;
        operations.length = 0;
      }
    }

    if (operations.length > 0) {
      const result = await collection.bulkWrite(operations, { ordered: false });
      backfilled += result.modifiedCount + result.upsertedCount;
    }
  }

  if (backfilled > 0) logger.info({ backfilled }, 'Backfilled sync metadata for existing documents');
  return { backfilled };
}

function timestampOf(doc: Record<string, unknown>): number {
  for (const key of ['updatedAt', 'createdAt', 'timestamp', 'borrowedAt', 'returnedAt']) {
    const value = doc[key];
    if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime();
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return Date.now();
}
