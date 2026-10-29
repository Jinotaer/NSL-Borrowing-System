import type { Document } from 'mongodb';
import { z } from 'zod';
import { ApiError } from './errors';

// Shared wire-format helpers for both the operational sync and the one-way
// backup endpoints. Keeping them together means the two routes cannot drift.

export const pushSchema = z.object({
  collection: z.string().min(1).max(80),
  payload: z.string().min(2).max(8 * 1024 * 1024),
});

export const docSchema = z
  .object({
    _id: z.string().min(1).max(200),
    updatedAt: z.number().int().positive(),
    deleted: z.boolean(),
  })
  .passthrough();

export type WireDoc = z.infer<typeof docSchema>;

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, 'INVALID_REQUEST', result.error.issues.map((issue) => issue.message).join('; '));
  }
  return result.data;
}

export function parseDoc(value: unknown): WireDoc {
  const result = docSchema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, 'INVALID_DOCUMENT', result.error.issues.map((issue) => issue.message).join('; '));
  }
  const doc = { ...(result.data as Record<string, unknown>) };
  delete doc.serverUpdatedAt;
  delete doc.dirty;
  delete doc.syncId;
  return doc as WireDoc;
}

/**
 * Last-write-wins update as a single aggregation pipeline. `$literal` is
 * essential: a domain field could legitimately begin with `$`, and without it
 * Mongo would interpret it as an aggregation expression. `$$NOW` gives every
 * accepted write a server clock value, independent of the device's clock.
 */
export function lwwPipeline(doc: WireDoc): Document[] {
  return [
    { $set: { __sync_incoming: { $literal: doc } } },
    {
      $replaceWith: {
        $cond: [
          {
            $or: [
              { $eq: [{ $type: '$updatedAt' }, 'missing'] },
              { $lt: ['$updatedAt', doc.updatedAt] },
            ],
          },
          { $mergeObjects: ['$__sync_incoming', { serverUpdatedAt: '$$NOW' }] },
          '$$ROOT',
        ],
      },
    },
    { $unset: '__sync_incoming' },
  ];
}
