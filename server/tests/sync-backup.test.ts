import http from 'http';
import mongoose from 'mongoose';
import { EJSON } from 'bson';
import { configureSync, syncNow, stopSyncScheduler } from '../src/sync/engine';
import { UserModel } from '../src/models/User';
import { AuditLogModel } from '../src/models/AuditLog';
import { SemesterModel } from '../src/models/Semester';
import { SystemSettingModel } from '../src/models/SystemSetting';
import { CounterModel } from '../src/models/Counter';
import { SettingsService } from '../src/services/SettingsService';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';

if (!/labtrack_test\b/.test(URI)) {
  throw new Error(`Refusing to run destructive sync tests against ${URI}`);
}

describe('one-way backup push', () => {
  const requests: Array<{ url: string; body: string }> = [];
  let server: http.Server;
  let rejectBackup = false;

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
        if (req.url === '/api/backup/push' && rejectBackup) {
          res.writeHead(403, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: { code: 'SCOPE_REQUIRED', message: 'no backup scope' } }));
          return;
        }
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
    await SemesterModel.create({
      semesterId: 'SY-1',
      term: '1ST',
      academicYear: '2026-2027',
      label: '1st Semester 2026-2027',
      startDate: new Date('2026-08-01'),
      endDate: new Date('2026-12-20'),
      createdBy: 'public-1',
    });
    await SettingsService.update('loanDays', 7, 'public-1');
    await CounterModel.create({ _id: 'borrow_transaction', seq: 41 });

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

  it('pushes users, audit logs, semesters, settings and counters one-way', async () => {
    const status = await syncNow('manual');
    expect(status.phase).toBe('DONE');
    expect(status.lastError).toBeNull();

    const backupCalls = requests.filter((entry) => entry.url === '/api/backup/push');
    expect(backupCalls).toHaveLength(5);

    const collections = backupCalls.map((entry) => (JSON.parse(entry.body) as { collection: string }).collection).sort();
    expect(collections).toEqual(['auditlogs', 'counters', 'semesters', 'systemsettings', 'users']);

    const userCall = backupCalls.find((entry) => (JSON.parse(entry.body) as { collection: string }).collection === 'users');
    const userDocs = EJSON.parse((JSON.parse(userCall!.body) as { payload: string }).payload, { relaxed: false }) as Array<Record<string, unknown>>;
    expect(userDocs[0].passwordHash).toBeUndefined();

    const counterCall = backupCalls.find((entry) => (JSON.parse(entry.body) as { collection: string }).collection === 'counters');
    const counterDocs = EJSON.parse((JSON.parse(counterCall!.body) as { payload: string }).payload, { relaxed: false }) as Array<Record<string, unknown>>;
    expect(counterDocs[0].localId).toBe('borrow_transaction');
    expect(Number(counterDocs[0].seq)).toBe(41);

    const pulled = requests
      .filter((entry) => entry.url === '/api/sync/pull')
      .map((entry) => (JSON.parse(entry.body) as { collection: string }).collection);
    expect(pulled).not.toContain('users');
    expect(pulled).not.toContain('auditlogs');
    expect(pulled).not.toContain('semesters');
    expect(pulled).not.toContain('systemsettings');
    expect(pulled).not.toContain('counters');

    expect(await UserModel.countDocuments({ dirty: true })).toBe(0);
    expect(await AuditLogModel.countDocuments({ dirty: true })).toBe(0);
    expect(await SemesterModel.countDocuments({ dirty: true })).toBe(0);
    expect(await SystemSettingModel.countDocuments({ dirty: true })).toBe(0);
    expect(await CounterModel.countDocuments({ dirty: true })).toBe(0);
  });

  it('keeps operational sync successful when backup is rejected', async () => {
    await SystemSettingModel.create({ key: 'finePolicy', value: 'per-day' });
    rejectBackup = true;
    const status = await syncNow('manual');
    rejectBackup = false;

    expect(status.phase).toBe('DONE');
    expect(status.lastError).toMatch(/^Backup: /);
  });
});
