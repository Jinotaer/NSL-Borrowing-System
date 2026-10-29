import http from 'http';
import mongoose from 'mongoose';
import { EJSON } from 'bson';
import { configureSync, syncNow, stopSyncScheduler } from '../src/sync/engine';
import { UserModel } from '../src/models/User';
import { AuditLogModel } from '../src/models/AuditLog';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';

if (!/labtrack_test\b/.test(URI)) {
  throw new Error(`Refusing to run destructive sync tests against ${URI}`);
}

describe('one-way backup push', () => {
  const requests: Array<{ url: string; body: string }> = [];
  let server: http.Server;

  beforeAll(async () => {
    await mongoose.connect(URI);
    await mongoose.connection.dropDatabase();

    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        if (req.url === '/health') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{"ok":true}');
          return;
        }
        requests.push({ url: req.url || '', body });
        if (req.url === '/api/sync/pull') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ docs: EJSON.stringify([], { relaxed: false }), nextCursor: null, hasMore: false }));
          return;
        }
        const parsed = body ? (JSON.parse(body) as { payload?: string }) : {};
        const docs = parsed.payload ? (EJSON.parse(parsed.payload, { relaxed: false }) as Array<{ _id: string }>) : [];
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ accepted: docs.map((doc) => doc._id), stale: [] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    await UserModel.create({
      publicId: 'public-1',
      idNumber: 'EMP-001',
      fullName: 'Admin',
      passwordHash: 'must-not-be-uploaded',
      role: 'ADMIN',
      active: true,
    });
    await AuditLogModel.create({
      auditId: 'AUD-1',
      actorId: 'public-1',
      action: 'CREATE',
      entityType: 'equipment',
      entityId: 'EQG-0001',
      timestamp: new Date(),
    });

    configureSync({
      enabled: true,
      url: `http://127.0.0.1:${port}`,
      token: 'test-device-token',
      intervalMs: 60_000,
      requestTimeoutMs: 2_000,
      backupEnabled: true,
    });
  });

  afterAll(async () => {
    stopSyncScheduler();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('pushes users and audit logs one-way without password hashes', async () => {
    const status = await syncNow('manual');
    expect(status.phase).toBe('DONE');
    expect(status.lastError).toBeNull();

    const backupCalls = requests.filter((entry) => entry.url === '/api/backup/push');
    expect(backupCalls).toHaveLength(2);

    const collections = backupCalls.map((entry) => (JSON.parse(entry.body) as { collection: string }).collection).sort();
    expect(collections).toEqual(['auditlogs', 'users']);

    const userCall = backupCalls.find((entry) => (JSON.parse(entry.body) as { collection: string }).collection === 'users');
    const userDocs = EJSON.parse((JSON.parse(userCall!.body) as { payload: string }).payload, { relaxed: false }) as Array<Record<string, unknown>>;
    expect(userDocs[0].passwordHash).toBeUndefined();

    const pulled = requests
      .filter((entry) => entry.url === '/api/sync/pull')
      .map((entry) => (JSON.parse(entry.body) as { collection: string }).collection);
    expect(pulled).not.toContain('users');
    expect(pulled).not.toContain('auditlogs');

    expect(await UserModel.countDocuments({ dirty: true })).toBe(0);
    expect(await AuditLogModel.countDocuments({ dirty: true })).toBe(0);
  });
});
