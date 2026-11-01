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
let syncToken: string;
let backupToken: string;

beforeAll(async () => {
  db = await connectDatabase(URI);
  await db.dropDatabase();
  await db.collection('sync_devices').insertOne({
    _id: 'test-device' as never,
    name: 'Test workstation',
    active: true,
    createdAt: new Date(),
  });
  syncToken = jwt.sign({ scope: 'sync', name: 'Test workstation' }, config.SYNC_JWT_SECRET, {
    subject: 'test-device',
    expiresIn: '1h',
    algorithm: 'HS256',
  });
  backupToken = jwt.sign({ scope: 'backup', name: 'Test workstation' }, config.SYNC_JWT_SECRET, {
    subject: 'test-device',
    expiresIn: '1h',
    algorithm: 'HS256',
  });
});

afterAll(async () => {
  await db.dropDatabase();
  await closeDatabase();
});

function wireDoc(id: string, updatedAt: number, extra: Record<string, unknown> = {}) {
  return { _id: id, updatedAt, deleted: false, ...extra };
}

function push(route: 'sync' | 'backup', token: string, collection: string, docs: unknown[]) {
  return request(app)
    .post(`/api/${route}/push`)
    .set('Authorization', `Bearer ${token}`)
    .send({ collection, payload: EJSON.stringify(docs, { relaxed: false }) });
}

describe('one-way backup protocol', () => {
  it('keeps sync and backup scopes separate', async () => {
    const noBackup = await push('backup', syncToken, 'users', [wireDoc('u-scope', 1000)]);
    expect(noBackup.status).toBe(403);
    expect(noBackup.body.error.code).toBe('SCOPE_REQUIRED');

    const noSync = await push('sync', backupToken, 'equipment', [wireDoc('e-scope', 1000)]);
    expect(noSync.status).toBe(403);
    expect(noSync.body.error.code).toBe('SCOPE_REQUIRED');
  });

  it('rejects operational collections on the backup route', async () => {
    const response = await push('backup', backupToken, 'equipment', [wireDoc('e-1', 1000)]);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('UNKNOWN_COLLECTION');
  });

  it('stores users without password hashes and updates them by LWW', async () => {
    const first = await push('backup', backupToken, 'users', [
      wireDoc('user-1', 1_000, {
        publicId: 'public-1',
        idNumber: 'EMP-001',
        fullName: 'Old Name',
        role: 'STAFF',
        active: true,
        passwordHash: 'must-never-leave-the-device',
      }),
    ]);
    expect(first.status).toBe(200);

    let stored = await db.collection('users').findOne({ _id: 'user-1' as never });
    expect(stored).toMatchObject({ role: 'STAFF', fullName: 'Old Name' });
    expect(stored?.passwordHash).toBeUndefined();

    await push('backup', backupToken, 'users', [
      wireDoc('user-1', 2_000, {
        publicId: 'public-1',
        idNumber: 'EMP-001',
        fullName: 'New Name',
        role: 'ADMIN',
        active: true,
        passwordHash: 'another-hash',
      }),
    ]);

    stored = await db.collection('users').findOne({ _id: 'user-1' as never });
    expect(stored).toMatchObject({ role: 'ADMIN', fullName: 'New Name' });
    expect(stored?.passwordHash).toBeUndefined();
  });

  it('treats audit rows as insert-only', async () => {
    const original = wireDoc('audit-1', 1_000, {
      auditId: 'AUD-1',
      actorId: 'public-1',
      action: 'CREATE',
      entityType: 'equipment',
      entityId: 'EQG-0001',
    });
    expect((await push('backup', backupToken, 'auditlogs', [original])).status).toBe(200);

    const rewrite = wireDoc('audit-1', 2_000, {
      auditId: 'AUD-1',
      actorId: 'public-1',
      action: 'DELETE',
      entityType: 'equipment',
      entityId: 'EQG-0001',
    });
    expect((await push('backup', backupToken, 'auditlogs', [rewrite])).status).toBe(200);

    const stored = await db.collection('auditlogs').findOne({ _id: 'audit-1' as never });
    expect(stored?.action).toBe('CREATE');
    expect(stored?.updatedAt).toBe(1_000);
  });

  it('accepts semester, settings and counter backups without exposing them to pull', async () => {
    expect(
      (
        await push('backup', backupToken, 'semesters', [
          wireDoc('sem-1', 1_000, { semesterId: 'SY-1', term: '1ST', label: '1st Semester 2026-2027' }),
        ])
      ).status,
    ).toBe(200);
    expect(
      (
        await push('backup', backupToken, 'systemsettings', [
          wireDoc('setting-1', 1_000, { key: 'loanDays', value: 7 }),
        ])
      ).status,
    ).toBe(200);
    expect(
      (
        await push('backup', backupToken, 'counters', [
          wireDoc('counter-1', 1_000, { localId: 'borrow_transaction', seq: 41 }),
        ])
      ).status,
    ).toBe(200);

    const semester = await db.collection('semesters').findOne({ _id: 'sem-1' as never });
    expect(semester).toMatchObject({ term: '1ST', label: '1st Semester 2026-2027' });
    const setting = await db.collection('systemsettings').findOne({ _id: 'setting-1' as never });
    expect(setting).toMatchObject({ key: 'loanDays', value: 7 });
    const counter = await db.collection('counters').findOne({ _id: 'counter-1' as never });
    expect(counter).toMatchObject({ localId: 'borrow_transaction', seq: 41 });

    const pull = await request(app)
      .post('/api/sync/pull')
      .set('Authorization', `Bearer ${syncToken}`)
      .send({ collection: 'semesters', cursor: null, limit: 10 });
    expect(pull.status).toBe(400);
    expect(pull.body.error.code).toBe('UNKNOWN_COLLECTION');
  });

  it('has no pull endpoint', async () => {
    const response = await request(app)
      .post('/api/backup/pull')
      .set('Authorization', `Bearer ${backupToken}`)
      .send({ collection: 'users', cursor: null, limit: 10 });
    expect(response.status).toBe(404);
  });
});
