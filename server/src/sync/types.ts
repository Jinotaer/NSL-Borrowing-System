// Shared sync contracts. These deliberately do not import any model, so schema
// plugins can depend on this file without creating a model <-> engine cycle.

/** Local-only fields added to every synced document. */
export interface SyncMetaFields {
  /** Stable UUID used as the document's `_id` at the cloud boundary. */
  syncId: string;
  /** Milliseconds since epoch. The local clock is the LWW version. */
  syncUpdatedAt: number;
  /** Local outbox flag. Never sent to the cloud. */
  dirty: boolean;
  /** Tombstone flag. Soft-deleted rows stay in both databases and stop syncing. */
  deleted: boolean;
}

/** A document exactly as it travels over the sync API. */
export interface WireDocument {
  _id: string;
  /** Milliseconds since epoch. */
  updatedAt: number;
  deleted: boolean;
  [key: string]: unknown;
}

export interface SyncConfig {
  enabled: boolean;
  url: string;
  token: string;
  /** When set, the desktop talks to Atlas directly and ignores url/token. */
  atlasUri: string;
  intervalMs: number;
  batchSize: number;
  requestTimeoutMs: number;
  /** Push users + audit logs one-way to /api/backup. Never pulls them back. */
  backupEnabled: boolean;
}

export interface SyncCollectionCount {
  collection: string;
  pending: number;
}

export interface SyncConflictRecord {
  at: number;
  collection: string;
  syncId: string;
  localUpdatedAt: number;
  remoteUpdatedAt: number;
}

export interface SyncStatus {
  configured: boolean;
  enabled: boolean;
  online: boolean;
  syncing: boolean;
  phase:
    | 'IDLE'
    | 'CONNECTING'
    | 'PUSHING'
    | 'PULLING'
    | 'BACKING_UP'
    | 'DONE'
    | 'ERROR'
    | 'DISABLED'
    | 'NOT_CONFIGURED';
  pending: number;
  pendingByCollection: SyncCollectionCount[];
  conflicts: number;
  lastSync: number | null;
  lastAttempt: number | null;
  lastPushAt: number | null;
  lastPullAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  batchSize: number;
  intervalMs: number;
  cloudUrl: string | null;
}

export interface PushResult {
  accepted: string[];
  stale: string[];
}

export interface PullResult {
  docs: WireDocument[];
  nextCursor: string | null;
  hasMore: boolean;
}
