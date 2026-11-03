import type { AnyBulkWriteOperation, Document } from 'mongodb';
import mongoose from 'mongoose';
import { logger } from '../utils/logger';
import type { AtlasSyncClient } from './atlasClient';

// Two computers can independently create the same identity row (a category, an
// account, a semester, a setting or a counter). Atlas enforces those business
// keys with unique indexes, while the push upserts by syncId, so the second
// computer would hit E11000 instead of updating the first computer's row.
//
// Before pushing, adopt the Atlas _id for a matching business key. Operational
// records are deliberately absent: two physical apparatus or equipment items
// may share a code and merging them would lose stock history.
const CATEGORY_COLLATION = { locale: 'en', strength: 2 } as const;

export async function adoptAtlasIdentities(client: AtlasSyncClient): Promise<void> {
  await reconcileCategories(client);
  await reconcileKeys(client, 'users', 'idNumber', 'idNumber');
  await reconcileKeys(client, 'semesters', 'semesterId', 'semesterId');
  await reconcileKeys(client, 'systemsettings', 'key', 'key');
  await reconcileCounters(client);
}

async function reconcileKeys(
  client: AtlasSyncClient,
  collectionName: string,
  localField: string,
  remoteField: string,
): Promise<void> {
  const collection = requireDb().collection(collectionName);
  const locals = await collection
    .find({ dirty: true, [localField]: { $type: 'string', $ne: '' } })
    .toArray();
  if (locals.length === 0) return;

  const values = [...new Set(locals.map((doc) => String(doc[localField])))];
  const remotes = await client.find(
    collectionName,
    { [remoteField]: { $in: values } },
    { projection: { _id: 1, [remoteField]: 1, updatedAt: 1 } },
  );
  const byKey = new Map(remotes.map((doc) => [String(doc[remoteField]), doc]));

  const operations: AnyBulkWriteOperation<Document>[] = [];
  for (const local of locals) {
    const remote = byKey.get(String(local[localField]));
    if (!remote || String(remote._id) === String(local.syncId)) continue;
    operations.push({
      updateOne: {
        filter: { _id: local._id },
        update: {
          $set: {
            syncId: String(remote._id),
            syncUpdatedAt: winningStamp(remote, local),
            dirty: true,
          },
        },
      },
    });
  }
  if (operations.length === 0) return;

  await collection.bulkWrite(operations, { ordered: false });
  logger.info(
    { collection: collectionName, adopted: operations.length },
    'Adopted Atlas identities before push',
  );
}

async function reconcileCategories(client: AtlasSyncClient): Promise<void> {
  const categories = requireDb().collection('apparatuscategories');
  const locals = await categories
    .find({ dirty: true, name: { $type: 'string', $ne: '' } })
    .toArray();
  if (locals.length === 0) return;

  const names = [...new Set(locals.map((doc) => String(doc.name)))];
  const prefixes = [
    ...new Set(
      locals
        .map((doc) => prefixKey(doc.codePrefix))
        .filter((prefix): prefix is string => Boolean(prefix)),
    ),
  ];
  const remotes = await client.find(
    'apparatuscategories',
    {
      $or: [
        { name: { $in: names } },
        ...(prefixes.length > 0 ? [{ codePrefix: { $in: prefixes } }] : []),
      ],
    },
    {
      collation: CATEGORY_COLLATION,
      projection: { _id: 1, name: 1, codePrefix: 1, categoryId: 1, updatedAt: 1 },
    },
  );

  const byName = new Map<string, Document>();
  const byPrefix = new Map<string, Document>();
  for (const remote of remotes) {
    const name = nameKey(remote.name);
    if (name && !byName.has(name)) byName.set(name, remote);
    const prefix = prefixKey(remote.codePrefix);
    if (prefix && !byPrefix.has(prefix)) byPrefix.set(prefix, remote);
  }

  let adopted = 0;
  for (const local of locals) {
    const nameMatch = byName.get(nameKey(local.name));
    const localPrefix = prefixKey(local.codePrefix);
    const prefixMatch = localPrefix ? byPrefix.get(localPrefix) : undefined;
    const remote = nameMatch ?? prefixMatch;
    if (!remote) continue;

    const remoteCategoryId =
      typeof remote.categoryId === 'string' && remote.categoryId ? remote.categoryId : '';
    const categoryId = remoteCategoryId || String(local.categoryId || '');
    // A local prefix owned by a different Atlas row would collide on push. The
    // name match is canonical, so take its prefix instead.
    const prefix =
      nameMatch && prefixMatch && String(nameMatch._id) !== String(prefixMatch._id)
        ? String(nameMatch.codePrefix || local.codePrefix || '')
        : String(local.codePrefix || '');
    const syncId = String(remote._id);

    if (
      syncId === String(local.syncId) &&
      categoryId === String(local.categoryId) &&
      prefix === String(local.codePrefix)
    ) {
      continue;
    }

    const stamp = winningStamp(remote, local);
    if (remoteCategoryId && remoteCategoryId !== String(local.categoryId)) {
      await rewriteCategoryRefs(String(local.categoryId || ''), remoteCategoryId, stamp);
    }
    await categories.updateOne(
      { _id: local._id },
      {
        $set: {
          syncId,
          ...(categoryId ? { categoryId } : {}),
          ...(prefix ? { codePrefix: prefix } : {}),
          syncUpdatedAt: stamp,
          dirty: true,
        },
      },
    );
    adopted += 1;
  }

  if (adopted > 0) {
    logger.info(
      { collection: 'apparatuscategories', adopted },
      'Adopted Atlas category identities before push',
    );
  }
}

async function rewriteCategoryRefs(oldId: string, newId: string, stamp: number): Promise<void> {
  if (!oldId) return;
  const db = requireDb();
  for (const name of ['apparatus', 'equipment']) {
    await db.collection(name).updateMany(
      { categoryId: oldId },
      { $set: { categoryId: newId, syncUpdatedAt: stamp, dirty: true } },
    );
  }
}

async function reconcileCounters(client: AtlasSyncClient): Promise<void> {
  const counters = requireDb().collection('counters');
  const locals = await counters.find({ dirty: true, _id: { $type: 'string' } }).toArray();
  if (locals.length === 0) return;

  const values = locals.map((doc) => String(doc._id));
  const remotes = await client.find(
    'counters',
    { localId: { $in: values } },
    { projection: { _id: 1, localId: 1, seq: 1, updatedAt: 1 } },
  );
  const byLocalId = new Map(remotes.map((doc) => [String(doc.localId), doc]));

  const operations: AnyBulkWriteOperation<Document>[] = [];
  for (const local of locals) {
    const remote = byLocalId.get(String(local._id));
    if (!remote || String(remote._id) === String(local.syncId)) continue;
    operations.push({
      updateOne: {
        filter: { _id: local._id },
        update: {
          $set: {
            syncId: String(remote._id),
            // Both sides keep numbering; resume after whichever is further.
            seq: Math.max(Number(local.seq) || 0, Number(remote.seq) || 0),
            syncUpdatedAt: winningStamp(remote, local),
            dirty: true,
          },
        },
      },
    });
  }
  if (operations.length === 0) return;

  await counters.bulkWrite(operations, { ordered: false });
  logger.info(
    { collection: 'counters', adopted: operations.length },
    'Adopted Atlas counter identities before push',
  );
}

// The local row now represents the merged record, so it has to win the LWW
// write even when the other computer's clock is ahead. Never move the local
// version backwards.
function winningStamp(remote: Document, local: Document): number {
  return Math.max(
    Date.now(),
    (Number(local.syncUpdatedAt) || 0) + 1,
    (Number(remote.updatedAt) || 0) + 1,
  );
}

function nameKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function prefixKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function requireDb() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected');
  return db;
}
