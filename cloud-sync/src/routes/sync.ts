import { Router } from 'express';
import { EJSON } from 'bson';
import type { Document, Filter } from 'mongodb';
import { z } from 'zod';
import { config } from '../config';
import { getDb } from '../db';
import { ApiError } from '../errors';
import { isSyncCollection } from '../collections';
import { lwwPipeline, parse, parseDoc, pushSchema } from '../payload';

export const syncRouter = Router();

const pullSchema = z.object({
  collection: z.string().min(1).max(80),
  cursor: z.string().max(4096).nullable().optional(),
  limit: z.number().int().min(1).max(config.SYNC_MAX_BATCH).optional(),
});

syncRouter.post('/push', async (req, res, next) => {
  try {
    const input = parse(pushSchema, req.body);
    if (!isSyncCollection(input.collection)) {
      throw new ApiError(400, 'UNKNOWN_COLLECTION', 'That collection is not syncable');
    }

    let parsed: unknown;
    try {
      parsed = EJSON.parse(input.payload, { relaxed: true });
    } catch {
      throw new ApiError(400, 'INVALID_PAYLOAD', 'Payload is not valid EJSON');
    }
    if (!Array.isArray(parsed)) throw new ApiError(400, 'INVALID_PAYLOAD', 'Payload must be an array');
    if (parsed.length === 0) return res.json({ accepted: [], stale: [] });
    if (parsed.length > config.SYNC_MAX_BATCH) {
      throw new ApiError(413, 'BATCH_TOO_LARGE', `At most ${config.SYNC_MAX_BATCH} documents per push`);
    }

    const docs = parsed.map((value) => parseDoc(value));
    const collection = getDb().collection(input.collection);
    const operations = docs.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id } as unknown as Filter<Document>,
        update: lwwPipeline(doc),
        upsert: true,
      },
    }));

    try {
      await collection.bulkWrite(operations, { ordered: false });
    } catch (error) {
      // A duplicate key here is a domain conflict (two devices minted the same
      // human-readable code). Surface it instead of silently dropping data.
      if (isDuplicateKey(error)) {
        throw new ApiError(
          409,
          'REMOTE_CONFLICT',
          'The cloud rejected a document because a unique domain key already exists',
        );
      }
      throw error;
    }

    // The client clears `dirty` only if its local `syncUpdatedAt` is unchanged.
    // Returning every id is correct even when the remote row was newer: the next
    // pull applies the winner.
    return res.json({ accepted: docs.map((doc) => doc._id), stale: [] });
  } catch (error) {
    next(error);
  }
});

syncRouter.post('/pull', async (req, res, next) => {
  try {
    const input = parse(pullSchema, req.body);
    if (!isSyncCollection(input.collection)) {
      throw new ApiError(400, 'UNKNOWN_COLLECTION', 'That collection is not syncable');
    }
    const limit = input.limit ?? config.SYNC_MAX_BATCH;
    const cursor = decodeCursor(input.cursor ?? null);

    const query = (cursor
      ? {
          $or: [
            { serverUpdatedAt: { $gt: cursor.serverUpdatedAt } },
            { serverUpdatedAt: cursor.serverUpdatedAt, _id: { $gt: cursor._id } },
          ],
        }
      : { serverUpdatedAt: { $exists: true } }) as unknown as Filter<Document>;

    const rows = await getDb()
      .collection(input.collection)
      .find(query)
      .sort({ serverUpdatedAt: 1, _id: 1 })
      .limit(limit + 1)
      .toArray();

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1] as (Document & { serverUpdatedAt?: Date }) | undefined;
    const nextCursor =
      last && last.serverUpdatedAt instanceof Date
        ? encodeCursor({ serverUpdatedAt: last.serverUpdatedAt, _id: String(last._id) })
        : input.cursor ?? null;

    return res.json({
      docs: EJSON.stringify(page, { relaxed: false }),
      nextCursor,
      hasMore,
    });
  } catch (error) {
    next(error);
  }
});

function decodeCursor(value: string | null): { serverUpdatedAt: Date; _id: string } | null {
  if (!value) return null;
  try {
    const raw = EJSON.parse(Buffer.from(value, 'base64url').toString('utf8'), { relaxed: false }) as {
      serverUpdatedAt?: unknown;
      _id?: unknown;
    };
    if (!(raw.serverUpdatedAt instanceof Date) || typeof raw._id !== 'string') {
      throw new Error('bad cursor shape');
    }
    return { serverUpdatedAt: raw.serverUpdatedAt, _id: raw._id };
  } catch {
    throw new ApiError(400, 'INVALID_CURSOR', 'Sync cursor is invalid');
  }
}

function encodeCursor(cursor: { serverUpdatedAt: Date; _id: string }): string {
  return Buffer.from(EJSON.stringify(cursor, { relaxed: false }), 'utf8').toString('base64url');
}

function isDuplicateKey(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  if (code === 11000) return true;
  const writeErrors = (error as { writeErrors?: Array<{ code?: number }> }).writeErrors;
  return Array.isArray(writeErrors) && writeErrors.some((entry) => entry.code === 11000);
}
