import { Router } from 'express';
import { EJSON } from 'bson';
import type { Document, Filter } from 'mongodb';
import { config } from '../config';
import { getDb } from '../db';
import { ApiError } from '../errors';
import { isBackupCollection } from '../collections';
import { lwwPipeline, parse, parseDoc, pushSchema } from '../payload';

export const backupRouter = Router();

// One-way: this router has no pull endpoint. Audit rows are insert-only so a
// device cannot rewrite history; user rows follow LWW but never carry a
// password hash, even if an older client sends one.
backupRouter.post('/push', async (req, res, next) => {
  try {
    const input = parse(pushSchema, req.body);
    if (!isBackupCollection(input.collection)) {
      throw new ApiError(400, 'UNKNOWN_COLLECTION', 'That collection is not a backup target');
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

    if (input.collection === 'auditlogs') {
      const operations = docs.map((doc) => {
        const { _id, ...rest } = doc;
        return {
          updateOne: {
            filter: { _id } as unknown as Filter<Document>,
            update: { $setOnInsert: rest },
            upsert: true,
          },
        };
      });
      await collection.bulkWrite(operations, { ordered: false });
      return res.json({ accepted: docs.map((doc) => doc._id), stale: [] });
    }

    const operations = docs.map((doc) => {
      const clean = { ...doc };
      delete clean.passwordHash;
      return {
        updateOne: {
          filter: { _id: clean._id } as unknown as Filter<Document>,
          update: lwwPipeline(clean),
          upsert: true,
        },
      };
    });
    await collection.bulkWrite(operations, { ordered: false });
    // Remove a hash written by an older client or a manual console edit.
    await collection.updateMany({ passwordHash: { $exists: true } }, { $unset: { passwordHash: '' } });

    return res.json({ accepted: docs.map((doc) => doc._id), stale: [] });
  } catch (error) {
    next(error);
  }
});
