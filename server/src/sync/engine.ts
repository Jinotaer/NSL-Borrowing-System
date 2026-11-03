import mongoose from 'mongoose';
import { createHash } from 'crypto';
import { newId } from '../utils/ids';
import { logger } from '../utils/logger';
import { AtlasSyncClient } from './atlasClient';
import { CloudSyncClient, CloudSyncError } from './cloudClient';
import { ALL_COLLECTIONS, BACKUP_COLLECTIONS, SYNC_COLLECTIONS, type SyncCollection } from './collections';
import { adoptAtlasIdentities } from './duplicateGuard';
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
  atlasUri: '',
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
    atlasUri: (next.atlasUri ?? config.atlasUri).trim(),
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
    configured: isTransportConfigured(),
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
    cloudUrl: config.atlasUri ? 'MongoDB Atlas' : config.url || null,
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
  if (!isTransportConfigured()) {
    state.phase = 'NOT_CONFIGURED';
    state.lastError = null;
    return getSyncStatus();
  }

  state.syncing = true;
  state.phase = 'CONNECTING';
  state.lastAttempt = Date.now();
  await persistState();

  const client = config.atlasUri
    ? new AtlasSyncClient(config.atlasUri, config.requestTimeoutMs)
    : new CloudSyncClient(config);
  try {
    const online = await client.health();
    if (!online) {
      throw new CloudSyncError(
        config.atlasUri
          ? 'MongoDB Atlas is unreachable. Local work is safe; retrying automatically.'
          : 'Cloud sync is unreachable. Local work is safe; retrying automatically.',
      );
    }
    state.online = true;

    state.phase = 'PUSHING';
    await persistState();
    if (client instanceof AtlasSyncClient) await backfillAtlasOnce();
    // Direct Atlas talks to the same collections from every PC, so two rows
    // can already own the same business key under different syncIds. Adopt the
    // Atlas identity before the upsert-by-_id push can hit a unique index.
    if (client instanceof AtlasSyncClient) await adoptAtlasIdentities(client);
    await pushAll(client, reason);

    state.phase = 'PULLING';
    await persistState();
    await pullAll(client);

    let backupError: string | null = null;
    if (config.backupEnabled && client instanceof CloudSyncClient) {
      state.phase = 'BACKING_UP';
      await persistState();
      try {
        await pushBackup(client, reason);
      } catch (error) {
        // A token without the backup scope, or a cloud that predates it, must
        // not stop the working data from syncing. Surface it without failing
        // the cycle: the operational push/pull above already succeeded.
        backupError = `Backup: ${describeError(error)}`;
        logger.warn({ err: error, reason }, 'Backup push failed; operational sync is unaffected');
      }
    }

    state.phase = 'DONE';
    state.online = true;
    state.lastSync = Date.now();
    state.lastError = backupError;
    state.lastErrorAt = backupError ? Date.now() : null;
    logger.info({ reason, pending: (await countPending()).reduce((sum, c) => sum + c.pending, 0) }, 'Cloud sync completed');
  } catch (error) {
    state.online = error instanceof CloudSyncError ? error.status === 0 ? false : true : false;
    state.phase = 'ERROR';
    state.lastError = describeError(error);
    state.lastErrorAt = Date.now();
    logger.warn({ err: error, reason }, 'Cloud sync failed; local work remains safe');
  } finally {
    if (client instanceof AtlasSyncClient) await client.close();
    state.syncing = false;
    await persistState();
  }

  return getSyncStatus();
}

export function startSyncScheduler(): void {
  if (schedulerTimer) return;

  unsubscribe = onLocalWrite(() => {
    if (!config.enabled || !isTransportConfigured()) return;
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

function isTransportConfigured(): boolean {
  return Boolean(config.atlasUri) || Boolean(config.url && config.token);
}

const ATLAS_BACKFILL_FLAG = 'atlas-backfill';

// Gateway backups stripped password hashes, and the rows it uploaded are marked
// clean locally, so switching to direct Atlas would otherwise leave accounts in
// the backup that cannot log in. The first direct cycle re-pushes every row
// once. Only `dirty` is set; the LWW timestamps stay untouched.
async function backfillAtlasOnce(): Promise<void> {
  const db = requireDb();
  const flags = db.collection('syncflags');
  // Keyed by target: pointing at a new database must seed it with the full
  // local copy, not just the rows edited since the last target.
  const target = createHash('sha256').update(config.atlasUri).digest('hex').slice(0, 16);
  const flag = `${ATLAS_BACKFILL_FLAG}:${target}`;
  if (await flags.findOne({ _id: flag as never })) return;
  for (const entry of ALL_COLLECTIONS) {
    await db.collection(entry.name).updateMany({}, { $set: { dirty: true } });
  }
  // Cursors belong to the previous target; a full pull is the only safe way to
  // merge data that already exists in the new database.
  await db.collection('synccursors').deleteMany({});
  await flags.updateOne(
    { _id: flag as never },
    { $set: { at: new Date() } },
    { upsert: true },
  );
}

export interface RestoreSummary {
  restored: Record<string, number>;
}

/**
 * Replace this computer's data with the Atlas copy. This is the recovery path
 * for a damaged or freshly installed PC: pull-only, no push first. Collections
 * that are empty in Atlas are left alone so a partial backup cannot erase local
 * work, and accounts without a password hash are skipped so the operator is
 * never locked out.
 */
export async function restoreFromAtlas(): Promise<RestoreSummary> {
  await loadState();
  if (!config.atlasUri) {
    throw new Error('Save an Atlas connection string before restoring.');
  }
  if (state.syncing) {
    throw new Error('A sync cycle is already running. Try again in a moment.');
  }

  state.syncing = true;
  state.phase = 'PULLING';
  state.lastAttempt = Date.now();
  await persistState();

  const client = new AtlasSyncClient(config.atlasUri, config.requestTimeoutMs);
  const restored: Record<string, number> = {};
  try {
    if (!(await client.health())) {
      throw new Error('MongoDB Atlas is unreachable. Nothing was restored.');
    }
    for (const entry of ALL_COLLECTIONS) {
      const docs = await pullEverything(client, entry.name);
      const usable = entry.name === 'users' ? usableUsers(docs) : docs;
      if (usable.length === 0) {
        restored[entry.name] = 0;
        continue;
      }
      restored[entry.name] = await replaceCollection(entry, usable);
    }
    await requireDb().collection('synccursors').deleteMany({});

    state.online = true;
    state.phase = 'DONE';
    state.lastSync = Date.now();
    state.lastError = null;
    state.lastErrorAt = null;
    state.lastPullAt = Date.now();
    logger.info({ restored }, 'Restored from Atlas');
    return { restored };
  } catch (error) {
    state.online = false;
    state.phase = 'ERROR';
    state.lastError = describeError(error);
    state.lastErrorAt = Date.now();
    logger.warn({ err: error }, 'Restore from Atlas failed');
    throw error;
  } finally {
    await client.close();
    state.syncing = false;
    await persistState();
  }
}

async function pullEverything(client: AtlasSyncClient, collection: string): Promise<WireDocument[]> {
  const docs: WireDocument[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await client.pull(collection, cursor, config.batchSize);
    docs.push(...result.docs);
    if (!result.hasMore || !result.nextCursor || result.nextCursor === cursor) return docs;
    cursor = result.nextCursor;
  }
  throw new Error(`Restore for ${collection} exceeded ${MAX_PAGES} pages. Refusing to spin.`);
}

async function replaceCollection(entry: SyncCollection, docs: WireDocument[]): Promise<number> {
  const collection = requireDb().collection(entry.name);
  const replacements = [...docs].sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
  await collection.deleteMany({});
  // Older gateway backups can hold several copies of the same business key
  // (equipment code, semester id, setting key) under different syncIds. Insert
  // newest first and let the local unique indexes reject the stale copies.
  let inserted = 0;
  for (const doc of replacements) {
    try {
      await collection.insertOne(toLocal(entry, doc, undefined));
      inserted += 1;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  return inserted;
}

function isDuplicateKey(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: number }).code === 11000);
}

// Multiple desktops may have backed up the same person under different syncIds.
// idNumber is the login identity, so keep the newest usable copy of each one.
function usableUsers(docs: WireDocument[]): WireDocument[] {
  const newest = new Map<string, WireDocument>();
  for (const doc of docs) {
    if (typeof doc.passwordHash !== 'string' || !doc.passwordHash) continue;
    const key = String(doc.idNumber || doc._id);
    const current = newest.get(key);
    if (!current || Number(doc.updatedAt) > Number(current.updatedAt)) newest.set(key, doc);
  }
  return [...newest.values()];
}

async function pushAll(client: CloudSyncClient | AtlasSyncClient, reason: string): Promise<void> {
  const collections = config.atlasUri ? ALL_COLLECTIONS : SYNC_COLLECTIONS;
  await pushCollections(client, collections, reason, false);
}

async function pushBackup(client: CloudSyncClient, reason: string): Promise<void> {
  await pushCollections(client, BACKUP_COLLECTIONS, reason, true);
}

async function pushCollections(
  client: CloudSyncClient | AtlasSyncClient,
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
  client: CloudSyncClient | AtlasSyncClient,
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
    const result =
      backup && client instanceof CloudSyncClient
        ? await client.backupPush(entry.name, wireDocs)
        : await client.push(entry.name, wireDocs);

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

// Routine pulls stay limited to operational data. Users, audit history,
// semesters, settings and counters are only brought back by an explicit
// restore: pulling them every cycle could duplicate a local account (the
// unique idNumber index) or rewrite another desktop's calendar.
async function pullAll(client: CloudSyncClient | AtlasSyncClient): Promise<void> {
  for (const entry of SYNC_COLLECTIONS) {
    await pullCollection(client, entry);
  }
  state.lastPullAt = Date.now();
}

async function pullCollection(
  client: CloudSyncClient | AtlasSyncClient,
  entry: SyncCollection,
): Promise<void> {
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
  const localId = doc._id;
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
    // Counters use a string _id as their identity; the wire _id is the syncId,
    // so keep the original alongside it for recovery.
    ...(typeof localId === 'string' ? { localId } : {}),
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

  if (entry.name === 'counters' && typeof remote.localId === 'string') {
    replacement._id = remote.localId;
  } else if (local?._id) {
    replacement._id = local._id;
  }
  if (entry.model.schema.path('updatedAt')) {
    replacement.updatedAt = new Date(Number(remote.updatedAt));
  }

  return replacement;
}

async function countPending(): Promise<SyncCollectionCount[]> {
  const collections = config.atlasUri || config.backupEnabled ? ALL_COLLECTIONS : SYNC_COLLECTIONS;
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
