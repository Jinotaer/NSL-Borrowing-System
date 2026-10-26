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

export function isSyncCollection(value: string): value is SyncCollectionName {
  return (SYNC_COLLECTIONS as readonly string[]).includes(value);
}
