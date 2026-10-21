import request from 'supertest';
import jwt from 'jsonwebtoken';
import { EJSON } from 'bson';
import type { Db } from 'mongodb';
import { buildCloudApp } from '../src/app';
import { config } from '../src/config';
import { closeDatabase, connectDatabase } from '../src/db';

const URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_cloud_test';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/labtrack_cloud_test\b/.test(URI)) {
  throw new Error(`Refusing to run destructive cloud tests against ${URI}`);
}
const app = buildCloudApp();

let db: Db;
let token: string;

beforeAll(async () => {
  db = await connectDatabase(URI);
  await db.dropDatabase();
  await db.collection('sync_devices').insertOne({
    _id: 'test-device' as never,
    name: 'Test workstation',
    active: true,
    createdAt: new Date(),
  });
  token = jwt.sign({ scope: 'sync', name: 'Test workstation' }, config.SYNC_JWT_SECRET, {
    subject: 'test-device',
    expiresIn: '1h',
    algorithm: 'HS256',
  });
});

afterAll(async () => {
  await db.dropDatabase();
  await closeDatabase();
});

function auth(req: request.Test) {
  return req.set('Authorization', `Bearer ${token}`);
}

function wireDoc(id: string, updatedAt: number, extra: Record<string, unknown> = {}) {
  return {
    _id: id,
    updatedAt,
    deleted: false,
    name: id,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...extra,
  };
}

function push(collection: string, docs: unknown[]) {
  return auth(request(app).post('/api/sync/push')).send({
    collection,
    payload: EJSON.stringify(docs, { relaxed: false }),
  });
}

function pull(collection: string, cursor: string | null = null, limit = 500) {
  return auth(request(app).post('/api/sync/pull')).send({ collection, cursor, limit });
}

describe('cloud sync protocol', () => {
  it('rejects an unauthenticated request', async () => {
    const response = await request(app).post('/api/sync/push').send({ collection: 'equipment', payload: '[]' });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects an unknown collection and malformed EJSON', async () => {
    const unknown = await push('users', [wireDoc('bad', 1000)]);
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('UNKNOWN_COLLECTION');

    const malformed = await auth(request(app).post('/api/sync/push')).send({
      collection: 'equipment',
      payload: 'not-ejson',
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('INVALID_PAYLOAD');
  });

  it('upserts with a server timestamp and strips local-only fields', async () => {
    const response = await push('equipment', [
      wireDoc('sync-1', 2_000, { dirty: true, syncId: 'should-not-survive', name: 'Microscope' }),
    ]);
    expect(response.status).toBe(200);
    expect(response.body.accepted).toEqual(['sync-1']);

    const remote = await db.collection('equipment').findOne({ _id: 'sync-1' as never });
    expect(remote).toMatchObject({
      _id: 'sync-1',
      updatedAt: 2_000,
      deleted: false,
      name: 'Microscope',
    });
    expect(remote?.serverUpdatedAt).toBeInstanceOf(Date);
    expect(remote?.dirty).toBeUndefined();
    expect(remote?.syncId).toBeUndefined();
  });

  it('keeps the newer document under last-write-wins', async () => {
    await push('equipment', [wireDoc('lww-1', 3_000, { name: 'newest' })]);
    const older = await push('equipment', [wireDoc('lww-1', 2_000, { name: 'older' })]);
    expect(older.status).toBe(200);

    let remote = await db.collection('equipment').findOne({ _id: 'lww-1' as never });
    expect(remote?.name).toBe('newest');
    expect(remote?.updatedAt).toBe(3_000);

    await push('equipment', [wireDoc('lww-1', 4_000, { name: 'even-newer' })]);
    remote = await db.collection('equipment').findOne({ _id: 'lww-1' as never });
    expect(remote?.name).toBe('even-newer');
    expect(remote?.updatedAt).toBe(4_000);
  });

  it('paginates by (serverUpdatedAt, _id) and returns tombstones', async () => {
    await push('apparatus', [
      wireDoc('page-1', 5_000, { name: 'Beaker' }),
      wireDoc('page-2', 5_000, { name: 'Flask', deleted: true }),
    ]);

    const first = await pull('apparatus', null, 1);
    expect(first.status).toBe(200);
    const firstDocs = EJSON.parse(first.body.docs, { relaxed: false }) as Array<Record<string, unknown>>;
    expect(firstDocs).toHaveLength(1);
    expect(first.body.hasMore).toBe(true);
    expect(typeof first.body.nextCursor).toBe('string');

    const second = await pull('apparatus', first.body.nextCursor, 1);
    const secondDocs = EJSON.parse(second.body.docs, { relaxed: false }) as Array<Record<string, unknown>>;
    expect(secondDocs).toHaveLength(1);
    expect(second.body.hasMore).toBe(false);

    const all = [...firstDocs, ...secondDocs];
    expect(all.map((doc) => doc._id).sort()).toEqual(['page-1', 'page-2']);
    expect(all.find((doc) => doc._id === 'page-2')?.deleted).toBe(true);

    const empty = await pull('apparatus', second.body.nextCursor, 1);
    expect(empty.status).toBe(200);
    expect(EJSON.parse(empty.body.docs, { relaxed: false })).toEqual([]);
  });

  it('rejects an invalid cursor instead of silently restarting', async () => {
    const response = await pull('equipment', 'not-a-cursor', 10);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CURSOR');
  });
});
