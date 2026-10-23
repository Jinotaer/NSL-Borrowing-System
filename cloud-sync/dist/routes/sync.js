"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncRouter = void 0;
const express_1 = require("express");
const bson_1 = require("bson");
const zod_1 = require("zod");
const config_1 = require("../config");
const db_1 = require("../db");
const errors_1 = require("../errors");
const collections_1 = require("../collections");
exports.syncRouter = (0, express_1.Router)();
const pushSchema = zod_1.z.object({
    collection: zod_1.z.string().min(1).max(80),
    payload: zod_1.z.string().min(2).max(8 * 1024 * 1024),
});
const pullSchema = zod_1.z.object({
    collection: zod_1.z.string().min(1).max(80),
    cursor: zod_1.z.string().max(4096).nullable().optional(),
    limit: zod_1.z.number().int().min(1).max(config_1.config.SYNC_MAX_BATCH).optional(),
});
const docSchema = zod_1.z
    .object({
    _id: zod_1.z.string().min(1).max(200),
    updatedAt: zod_1.z.number().int().positive(),
    deleted: zod_1.z.boolean(),
})
    .passthrough();
exports.syncRouter.post('/push', async (req, res, next) => {
    try {
        const input = parse(pushSchema, req.body);
        if (!(0, collections_1.isSyncCollection)(input.collection)) {
            throw new errors_1.ApiError(400, 'UNKNOWN_COLLECTION', 'That collection is not syncable');
        }
        let parsed;
        try {
            parsed = bson_1.EJSON.parse(input.payload, { relaxed: true });
        }
        catch {
            throw new errors_1.ApiError(400, 'INVALID_PAYLOAD', 'Payload is not valid EJSON');
        }
        if (!Array.isArray(parsed))
            throw new errors_1.ApiError(400, 'INVALID_PAYLOAD', 'Payload must be an array');
        if (parsed.length === 0)
            return res.json({ accepted: [], stale: [] });
        if (parsed.length > config_1.config.SYNC_MAX_BATCH) {
            throw new errors_1.ApiError(413, 'BATCH_TOO_LARGE', `At most ${config_1.config.SYNC_MAX_BATCH} documents per push`);
        }
        const docs = parsed.map((value) => parseDoc(value));
        const collection = (0, db_1.getDb)().collection(input.collection);
        const operations = docs.map((doc) => ({
            updateOne: {
                filter: { _id: doc._id },
                update: lwwPipeline(doc),
                upsert: true,
            },
        }));
        try {
            await collection.bulkWrite(operations, { ordered: false });
        }
        catch (error) {
            // A duplicate key here is a domain conflict (two devices minted the same
            // human-readable code). Surface it instead of silently dropping data.
            if (isDuplicateKey(error)) {
                throw new errors_1.ApiError(409, 'REMOTE_CONFLICT', 'The cloud rejected a document because a unique domain key already exists');
            }
            throw error;
        }
        // The client clears `dirty` only if its local `syncUpdatedAt` is unchanged.
        // Returning every id is correct even when the remote row was newer: the next
        // pull applies the winner.
        return res.json({ accepted: docs.map((doc) => doc._id), stale: [] });
    }
    catch (error) {
        next(error);
    }
});
exports.syncRouter.post('/pull', async (req, res, next) => {
    try {
        const input = parse(pullSchema, req.body);
        if (!(0, collections_1.isSyncCollection)(input.collection)) {
            throw new errors_1.ApiError(400, 'UNKNOWN_COLLECTION', 'That collection is not syncable');
        }
        const limit = input.limit ?? config_1.config.SYNC_MAX_BATCH;
        const cursor = decodeCursor(input.cursor ?? null);
        const query = (cursor
            ? {
                $or: [
                    { serverUpdatedAt: { $gt: cursor.serverUpdatedAt } },
                    { serverUpdatedAt: cursor.serverUpdatedAt, _id: { $gt: cursor._id } },
                ],
            }
            : { serverUpdatedAt: { $exists: true } });
        const rows = await (0, db_1.getDb)()
            .collection(input.collection)
            .find(query)
            .sort({ serverUpdatedAt: 1, _id: 1 })
            .limit(limit + 1)
            .toArray();
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page[page.length - 1];
        const nextCursor = last && last.serverUpdatedAt instanceof Date
            ? encodeCursor({ serverUpdatedAt: last.serverUpdatedAt, _id: String(last._id) })
            : input.cursor ?? null;
        return res.json({
            docs: bson_1.EJSON.stringify(page, { relaxed: false }),
            nextCursor,
            hasMore,
        });
    }
    catch (error) {
        next(error);
    }
});
function parse(schema, value) {
    const result = schema.safeParse(value);
    if (!result.success) {
        throw new errors_1.ApiError(400, 'INVALID_REQUEST', result.error.issues.map((issue) => issue.message).join('; '));
    }
    return result.data;
}
function parseDoc(value) {
    const result = docSchema.safeParse(value);
    if (!result.success) {
        throw new errors_1.ApiError(400, 'INVALID_DOCUMENT', result.error.issues.map((issue) => issue.message).join('; '));
    }
    const doc = { ...result.data };
    delete doc.serverUpdatedAt;
    delete doc.dirty;
    delete doc.syncId;
    return doc;
}
/**
 * Last-write-wins update as a single aggregation pipeline. `$literal` is
 * essential: a domain field could legitimately begin with `$`, and without it
 * Mongo would interpret it as an aggregation expression. `$$NOW` gives every
 * accepted write a server clock value, independent of the device's clock.
 */
function lwwPipeline(doc) {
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
function decodeCursor(value) {
    if (!value)
        return null;
    try {
        const raw = bson_1.EJSON.parse(Buffer.from(value, 'base64url').toString('utf8'), { relaxed: false });
        if (!(raw.serverUpdatedAt instanceof Date) || typeof raw._id !== 'string') {
            throw new Error('bad cursor shape');
        }
        return { serverUpdatedAt: raw.serverUpdatedAt, _id: raw._id };
    }
    catch {
        throw new errors_1.ApiError(400, 'INVALID_CURSOR', 'Sync cursor is invalid');
    }
}
function encodeCursor(cursor) {
    return Buffer.from(bson_1.EJSON.stringify(cursor, { relaxed: false }), 'utf8').toString('base64url');
}
function isDuplicateKey(error) {
    if (!error || typeof error !== 'object')
        return false;
    const code = error.code;
    if (code === 11000)
        return true;
    const writeErrors = error.writeErrors;
    return Array.isArray(writeErrors) && writeErrors.some((entry) => entry.code === 11000);
}
//# sourceMappingURL=sync.js.map