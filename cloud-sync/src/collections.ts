// Exactly the same names the desktop sync engine uses. A device token cannot
// touch users, audit logs, settings, counters or the sync bookkeeping.
export const SYNC_COLLECTIONS = [
  'equipment',
  'apparatus',
  'apparatuscategories',
  'borrowbatches',
  'borrowingtransactions',
  'returnrecords',
  'inventorymovements',
  'conditionlogs',
  'chemicals',
  'chemicaltransactions',
] as const;

export type SyncCollectionName = (typeof SYNC_COLLECTIONS)[number];

// One-way backup targets. These are accepted only on /api/backup and are never
// returned by the pull endpoint, so a cloud copy can never mint a local account
// or rewrite a local audit row.
export const BACKUP_COLLECTIONS = ['users', 'auditlogs'] as const;

export type BackupCollectionName = (typeof BACKUP_COLLECTIONS)[number];

export function isSyncCollection(value: unknown): value is SyncCollectionName {
  return typeof value === 'string' && (SYNC_COLLECTIONS as readonly string[]).includes(value);
}

export function isBackupCollection(value: unknown): value is BackupCollectionName {
  return typeof value === 'string' && (BACKUP_COLLECTIONS as readonly string[]).includes(value);
}
