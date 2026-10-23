export declare const SYNC_COLLECTIONS: readonly ["equipment", "apparatus", "apparatuscategories", "borrowbatches", "borrowingtransactions", "returnrecords", "inventorymovements", "conditionlogs"];
export type SyncCollectionName = (typeof SYNC_COLLECTIONS)[number];
export declare function isSyncCollection(value: string): value is SyncCollectionName;
