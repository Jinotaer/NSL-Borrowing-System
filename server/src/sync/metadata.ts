import type { Schema } from 'mongoose';
import { newId } from '../utils/ids';
import { signalLocalWrite } from './signal';
import type { SyncMetaFields } from './types';

export type { SyncMetaFields } from './types';

// All synced collections share four local fields. Keeping the metadata in one
// plugin means a new write path cannot forget to mark a document dirty, and a
// new synced model only needs one line at the bottom of its schema.
export function syncMetadataPlugin(schema: Schema): void {
  schema.add({
    syncId: { type: String, default: () => newId() },
    syncUpdatedAt: { type: Number, default: () => Date.now() },
    dirty: { type: Boolean, default: true },
    deleted: { type: Boolean, default: false },
  });

  // Partial + unique: a document without syncId (only possible before the
  // startup backfill) must not collide with another such document on a null key.
  schema.index(
    { syncId: 1 },
    { unique: true, name: 'syncId_1', partialFilterExpression: { syncId: { $exists: true } } },
  );
  schema.index(
    { dirty: 1 },
    { name: 'dirty_1', partialFilterExpression: { dirty: true } },
  );
  schema.index({ syncUpdatedAt: 1, syncId: 1 }, { name: 'sync_updatedAt_syncId_1' });

  schema.pre('save', function (next) {
    const doc = this as unknown as SyncMetaFields;
    if (!doc.syncId) doc.syncId = newId();
    doc.dirty = true;
    doc.syncUpdatedAt = Date.now();
    signalLocalWrite();
    next();
  });

  schema.pre('insertMany', function (next, docs: Array<Partial<SyncMetaFields>>) {
    const now = Date.now();
    for (const doc of docs) {
      if (!doc.syncId) doc.syncId = newId();
      doc.dirty = true;
      doc.syncUpdatedAt = now;
    }
    signalLocalWrite();
    next();
  });

  const stampUpdate = function (this: {
    getUpdate: () => unknown;
    setUpdate: (update: unknown) => void;
  }, next: (err?: Error) => void) {
    const update = this.getUpdate();
    if (!update || Array.isArray(update)) return next();

    const record = update as Record<string, unknown>;
    const existingSet =
      record.$set && typeof record.$set === 'object'
        ? (record.$set as Record<string, unknown>)
        : {};
    const existingSetOnInsert =
      record.$setOnInsert && typeof record.$setOnInsert === 'object'
        ? (record.$setOnInsert as Record<string, unknown>)
        : {};
    this.setUpdate({
      ...record,
      $set: {
        ...existingSet,
        syncUpdatedAt: Date.now(),
        dirty: true,
      },
      $setOnInsert: {
        syncId: newId(),
        deleted: false,
        ...existingSetOnInsert,
      },
    });
    signalLocalWrite();
    next();
  };

  schema.pre('updateOne', stampUpdate);
  schema.pre('updateMany', stampUpdate);
  schema.pre('findOneAndUpdate', stampUpdate);

  // Keep tombstones invisible to the rest of the application without asking
  // every repository and report to remember `deleted: false`. Sync itself reads
  // raw driver collections, so it still sees both live rows and tombstones.
  const hideDeleted = function (this: {
    getFilter: () => Record<string, unknown>;
    where: (filter: Record<string, unknown>) => unknown;
  }, next: (err?: Error) => void) {
    const filter = this.getFilter();
    if (filter.deleted === undefined) this.where({ deleted: { $ne: true } });
    next();
  };

  schema.pre(/^find/, hideDeleted);
  schema.pre('countDocuments', hideDeleted);

  schema.pre('aggregate', function (next) {
    const pipeline = this.pipeline();
    const hasDeletedStage =
      pipeline.length > 0 &&
      Object.prototype.hasOwnProperty.call(pipeline[0], '$match') &&
      (pipeline[0] as { $match?: Record<string, unknown> }).$match?.deleted !== undefined;
    if (!hasDeletedStage) pipeline.unshift({ $match: { deleted: { $ne: true } } });
    next();
  });
}

export function isSyncableDocument(doc: unknown): doc is SyncMetaFields {
  if (!doc || typeof doc !== 'object') return false;
  const value = doc as Partial<SyncMetaFields>;
  return typeof value.syncId === 'string' && typeof value.syncUpdatedAt === 'number';
}
