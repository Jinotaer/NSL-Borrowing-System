import mongoose from 'mongoose';
import { newId } from '../utils/ids';
import { logger } from '../utils/logger';
import { CloudSyncClient, CloudSyncError } from './cloudClient';
import { ALL_COLLECTIONS, BACKUP_COLLECTIONS, SYNC_COLLECTIONS, type SyncCollection } from './collections';
import { onLocalWrite } from './signal';
import type {
  PullResult,
  PushResult,
  SyncCollectionCount,
  SyncConfig,
  SyncConflictRecord,
  SyncStatus,
  WireDocument,
} from './types';

interface PersistedState {
  online: boolean;
  syncing: boolean;
  phase: SyncStatus['phase'];
  lastSync: number | null;
  lastAttempt: number | null;
  lastPushAt: number | null;
  lastPullAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  conflicts: number;
}

const STORAGE_KEY = 'global';
const MAX_PAGES = 2000;

let config: SyncConfig = {
  enabled: false,
  url: '',
  token: '',
  intervalMs: 60_000,
  batchSize: 500,
  requestTimeoutMs: 20_000,
  backupEnabled: false,
};

let state: PersistedState = {
  online: false,
  syncing: false,
  phase: 'IDLE',
  lastSync: null,
  lastAttempt: null,
  lastPushAt: null,
  lastPullAt: null,
  lastError: null,
  lastErrorAt: null,
  conflicts: 0,
};

let stateLoaded = false;
let schedulerTimer: NodeJS.Timeout | null = null;
let debounceTimer: NodeJS.Timeout | null = null;
let initialTimer: NodeJS.Timeout | null = null;
let unsubscribe: (() => void) | null = null;

export function configureSync(next: Partial<SyncConfig>): SyncConfig {
  config = {
    ...config,
    ...next,
    url: (next.url ?? config.url).trim(),
    token: (next.token ?? config.token).trim(),
    intervalMs: Math.max(5_000, next.intervalMs ?? config.intervalMs),
    batchSize: Math.min(500, Math.max(1, next.batchSize ?? config.batchSize)),
    requestTimeoutMs: Math.max(1_000, next.requestTimeoutMs ?? config.requestTimeoutMs),
  };
  return config;
}

export function getSyncConfig(): SyncConfig {
  return { ...config };
}

export async function getSyncStatus(): Promise<SyncStatus> {
  await loadState();
  const pendingByCollection = await countPending();
  const pending = pendingByCollection.reduce((sum, entry) => sum + entry.pending, 0);
  return {
    configured: Boolean(config.url && config.token),
    enabled: config.enabled,
    online: state.online,
    syncing: state.syncing,
    phase: state.phase,
    pending,
    pendingByCollection,
    conflicts: state.conflicts,
    lastSync: state.lastSync,
    lastAttempt: state.lastAttempt,
    lastPushAt: state.lastPushAt,
    lastPullAt: state.lastPullAt,
    lastError: state.lastError,
    lastErrorAt: state.lastErrorAt,
    batchSize: config.batchSize,
    intervalMs: config.intervalMs,
    cloudUrl: config.url || null,
  };
}

/**
 * Push every dirty document, then pull remote changes. The function never
 * throws for expected sync failures: the status object carries the error so a
 * manual button and the background scheduler share one code path.
 */
export async function syncNow(reason: 'manual' | 'scheduled' | 'local-write' | 'startup' = 'manual'): Promise<SyncStatus> {
  await loadState();
  if (state.syncing) return getSyncStatus();

  if (!config.enabled) {
    state.phase = 'DISABLED';
    state.lastError = null;
    return getSyncStatus();
  }
  if (!config.url || !config.token) {
    state.phase = 'NOT_CONFIGURED';
    state.lastError = null;
    return getSyncStatus();
  }

  state.syncing = true;
  state.phase = 'CONNECTING';
  state.lastAttempt = Date.now();
  await persistState();

  const client = new CloudSyncClient(config);
  try {
    const online = await client.health();
    if (!online) throw new CloudSyncError('Cloud sync is unreachable. Local work is safe; retrying automatically.');
    state.online = true;

    state.phase = 'PUSHING';
    await persistState();
    await pushAll(client, reason);

    state.phase = 'PULLING';
    await persistState();
    await pullAll(client);

    if (config.backupEnabled) {
      state.phase = 'BACKING_UP';
      await persistState();
      await pushBackup(client, reason);
    }

    state.phase = 'DONE';
    state.online = true;
    state.lastSync = Date.now();
    state.lastError = null;
    state.lastErrorAt = null;
    logger.info({ reason, pending: (await countPending()).reduce((sum, c) => sum + c.pending, 0) }, 'Cloud sync completed');
  } catch (error) {
    state.online = error instanceof CloudSyncError ? error.status === 0 ? false : true : false;
    state.phase = 'ERROR';
    state.lastError = describeError(error);
    state.lastErrorAt = Date.now();
    logger.warn({ err: error, reason }, 'Cloud sync failed; local work remains safe');
  } finally {
    state.syncing = false;
    await persistState();
  }

  return getSyncStatus();
}

export function startSyncScheduler(): void {
  if (schedulerTimer) return;

  unsubscribe = onLocalWrite(() => {
    if (!config.enabled || !config.url || !config.token) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void syncNow('local-write');
    }, 1_500);
    debounceTimer.unref();
  });

  schedulerTimer = setInterval(() => {
    void syncNow('scheduled');
  }, config.intervalMs);
  schedulerTimer.unref();

  initialTimer = setTimeout(() => {
    initialTimer = null;
    void syncNow('startup');
  }, 2_000);
  initialTimer.unref();
}

export function stopSyncScheduler(): void {
  if (schedulerTimer) clearInterval(schedulerTimer);
  if (debounceTimer) clearTimeout(debounceTimer);
  if (initialTimer) clearTimeout(initialTimer);
  if (unsubscribe) unsubscribe();
  schedulerTimer = null;
  debounceTimer = null;
  initialTimer = null;
  unsubscribe = null;
}

async function pushAll(client: CloudSyncClient, reason: string): Promise<void> {
  await pushCollections(client, SYNC_COLLECTIONS, reason, false);
}

async function pushBackup(client: CloudSyncClient, reason: string): Promise<void> {
  await pushCollections(client, BACKUP_COLLECTIONS, reason, true);
}

async function pushCollections(
  client: CloudSyncClient,
  collections: SyncCollection[],
  reason: string,
  backup: boolean,
): Promise<void> {
  for (const entry of collections) {
    await pushCollection(client, entry, reason, backup);
  }
  state.lastPushAt = Date.now();
}

async function pushCollection(
  client: CloudSyncClient,
  entry: SyncCollection,
  reason: string,
  backup: boolean,
): Promise<void> {
  const db = requireDb();
  const collection = db.collection(entry.name);

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const docs = await collection
      .find({ dirty: true })
      .sort({ syncUpdatedAt: 1, syncId: 1 })
      .limit(config.batchSize)
      .toArray();

    if (docs.length === 0) return;

    const withoutSyncId = docs.filter((doc) => typeof doc.syncId !== 'string' || !doc.syncId);
    if (withoutSyncId.length > 0) {
      await collection.bulkWrite(
        withoutSyncId.map((doc) => ({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: { syncId: newId(), syncUpdatedAt: Date.now(), dirty: true } },
          },
        })),
        { ordered: false },
      );
      continue;
    }

    const wireDocs = docs.map((doc) => toWire(doc, backup && entry.name === 'users'));
    const result = backup ? await client.backupPush(entry.name, wireDocs) : await client.push(entry.name, wireDocs);

    const accepted = new Set(result.accepted);
    const stale = new Set(result.stale);

    const updates = docs
      .filter((doc) => accepted.has(String(doc.syncId)) || stale.has(String(doc.syncId)))
      .map((doc) => ({
        updateOne: {
          filter: {
            _id: doc._id,
            dirty: true,
            syncUpdatedAt: doc.syncUpdatedAt,
          },
          update: { $set: { dirty: false } },
        },
      }));

    if (updates.length === 0) {
      logger.warn({ collection: entry.name, reason }, 'Cloud accepted a batch but no local row could be matched; leaving it for the next tick');
      return;
    }
    await collection.bulkWrite(updates, { ordered: false });

    const staleDocs = docs.filter((doc) => stale.has(String(doc.syncId)));
    for (const doc of staleDocs) {
      await recordConflict({
        at: Date.now(),
        collection: entry.name,
        syncId: String(doc.syncId),
        localUpdatedAt: Number(doc.syncUpdatedAt) || 0,
        remoteUpdatedAt: 0,
      });
    }
    if (staleDocs.length > 0) {
      state.conflicts += staleDocs.length;
    }

    if (accepted.size === 0 && stale.size === 0) {
      logger.warn({ collection: entry.name, reason }, 'Cloud push made no progress; leaving the batch for the next tick');
      return;
    }
  }

  throw new Error(`Push for ${entry.name} exceeded ${MAX_PAGES} pages. Refusing to spin.`);
}

async function pullAll(client: CloudSyncClient): Promise<void> {
  for (const entry of SYNC_COLLECTIONS) {
    await pullCollection(client, entry);
  }
  state.lastPullAt = Date.now();
}

async function pullCollection(client: CloudSyncClient, entry: SyncCollection): Promise<void> {
  const db = requireDb();
  const cursors = db.collection('synccursors');
  const cursorDoc = (await cursors.findOne({ _id: entry.name } as never)) as
    | { cursor?: string }
    | null;
  let cursor = cursorDoc?.cursor ?? null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result: PullResult = await client.pull(entry.name, cursor, config.batchSize);
    if (result.docs.length === 0) {
      if (result.nextCursor && result.nextCursor !== cursor) {
        await saveCursor(entry.name, result.nextCursor);
      }
      return;
    }

    await applyRemoteDocs(entry, result.docs);

    if (result.nextCursor && result.nextCursor !== cursor) {
      cursor = result.nextCursor;
      await saveCursor(entry.name, cursor);
    }

    if (!result.hasMore) return;
    if (!result.nextCursor) return;
  }

  throw new Error(`Pull for ${entry.name} exceeded ${MAX_PAGES} pages. Refusing to spin.`);
}

async function applyRemoteDocs(entry: SyncCollection, docs: WireDocument[]): Promise<void> {
  const db = requireDb();
  const collection = db.collection(entry.name);
  const ids = docs.map((doc) => doc._id).filter((id): id is string => typeof id === 'string');

  const locals = await collection.find({ syncId: { $in: ids } }).toArray();
  const localBySyncId = new Map(locals.map((doc) => [String(doc.syncId), doc]));
  const operations: Array<{
    replaceOne: {
      filter: { syncId: string };
      replacement: Record<string, unknown>;
      upsert: boolean;
    };
  }> = [];

  for (const remote of docs) {
    if (!remote || typeof remote._id !== 'string' || !Number.isFinite(remote.updatedAt)) continue;
    const local = localBySyncId.get(remote._id);
    const remoteUpdatedAt = Number(remote.updatedAt);

    if (local) {
      const localUpdatedAt = Number(local.syncUpdatedAt) || 0;
      if (local.dirty && localUpdatedAt > remoteUpdatedAt) {
        state.conflicts += 1;
        await recordConflict({
          at: Date.now(),
          collection: entry.name,
          syncId: remote._id,
          localUpdatedAt,
          remoteUpdatedAt,
        });
        continue;
      }
      if (!local.dirty && localUpdatedAt >= remoteUpdatedAt) continue;
    }

    const replacement = toLocal(entry, remote, local);
    operations.push({
      replaceOne: {
        filter: { syncId: remote._id },
        replacement,
        upsert: true,
      },
    });
  }

  if (operations.length === 0) return;
  await collection.bulkWrite(operations, { ordered: false });
}

function toWire(doc: Record<string, unknown>, stripPasswordHash = false): WireDocument {
  const wire: Record<string, unknown> = { ...doc };
  delete wire._id;
  delete wire.syncId;
  delete wire.syncUpdatedAt;
  delete wire.dirty;
  delete wire.deleted;
  delete wire.__v;
  delete wire.serverUpdatedAt;
  if (stripPasswordHash) delete wire.passwordHash;

  return {
    ...wire,
    _id: String(doc.syncId),
    updatedAt: Number(doc.syncUpdatedAt) || Date.now(),
    deleted: doc.deleted === true,
  };
}

function toLocal(
  entry: SyncCollection,
  remote: WireDocument,
  local: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const replacement: Record<string, unknown> = { ...remote };
  delete replacement._id;
  delete replacement.updatedAt;
  delete replacement.deleted;
  delete replacement.serverUpdatedAt;
  delete replacement.dirty;
  delete replacement.syncId;

  replacement.syncId = remote._id;
  replacement.syncUpdatedAt = Number(remote.updatedAt);
  replacement.dirty = false;
  replacement.deleted = remote.deleted === true;

  if (local?._id) replacement._id = local._id;
  if (entry.model.schema.path('updatedAt')) {
    replacement.updatedAt = new Date(Number(remote.updatedAt));
  }

  return replacement;
}

async function countPending(): Promise<SyncCollectionCount[]> {
  const collections = config.backupEnabled ? ALL_COLLECTIONS : SYNC_COLLECTIONS;
  const db = mongoose.connection.db;
  if (!db) return collections.map((entry) => ({ collection: entry.name, pending: 0 }));
  return Promise.all(
    collections.map(async (entry) => ({
      collection: entry.name,
      pending: await db.collection(entry.name).countDocuments({ dirty: true }),
    })),
  );
}

async function loadState(): Promise<void> {
  if (stateLoaded) return;
  const db = mongoose.connection.db;
  if (!db) return;
  const stored = (await db.collection('syncstate').findOne({ _id: STORAGE_KEY } as never)) as
    | (Partial<PersistedState> & { _id?: unknown })
    | null;
  if (stored) {
    const { _id: _ignored, ...storedState } = stored;
    state = {
      ...state,
      ...storedState,
      syncing: false,
    };
  }
  stateLoaded = true;
}

async function persistState(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) return;
  const persisted: Record<string, unknown> = { ...state };
  delete persisted._id;
  await db.collection('syncstate').updateOne(
    { _id: STORAGE_KEY } as never,
    { $set: { ...persisted, updatedAt: new Date() } },
    { upsert: true },
  );
}

async function saveCursor(collection: string, cursor: string): Promise<void> {
  const db = requireDb();
  await db
    .collection('synccursors')
    .updateOne(
      { _id: collection } as never,
      { $set: { cursor, updatedAt: new Date() } },
      { upsert: true },
    );
}

async function recordConflict(conflict: SyncConflictRecord): Promise<void> {
  try {
    const db = requireDb();
    await db.collection('syncconflicts').insertOne({ ...conflict });
  } catch (error) {
    logger.warn({ err: error }, 'Could not record sync conflict');
  }
}

function describeError(error: unknown): string {
  if (error instanceof CloudSyncError) {
    if (error.body) {
      try {
        const parsed = JSON.parse(error.body) as { error?: { message?: string } };
        if (parsed.error?.message) return parsed.error.message;
      } catch {
        // The body was not JSON; fall through to the status message.
      }
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

function requireDb() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected');
  return db;
}

// Used by tests and the startup path to reset the loaded snapshot after a
// dropped database.
export function resetSyncStateForTests(): void {
  stateLoaded = false;
  state = {
    online: false,
    syncing: false,
    phase: 'IDLE',
    lastSync: null,
    lastAttempt: null,
    lastPushAt: null,
    lastPullAt: null,
    lastError: null,
    lastErrorAt: null,
    conflicts: 0,
  };
}
