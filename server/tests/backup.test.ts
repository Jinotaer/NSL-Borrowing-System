import request from 'supertest';
import type { Response as SuperAgentResponse } from 'superagent';
import mongoose from 'mongoose';
import JSZip from 'jszip';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { SemesterModel } from '../src/models/Semester';
import { SystemSettingModel } from '../src/models/SystemSetting';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { ALL_COLLECTIONS } from '../src/sync/collections';

// Integration tests run against a dedicated local test DB. Restore needs a
// replica set because it replaces every collection in one transaction.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';

if (!/labtrack_test\b/.test(URI)) {
  throw new Error(`Refusing to run destructive backup tests against ${URI}`);
}

const app = buildApp();
let adminToken = '';
let staffToken = '';
let backup: Buffer;
let originalLabel = '';

function binaryParser(
  res: SuperAgentResponse,
  callback: (error: Error | null, body: Buffer) => void,
) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

async function login(identifier: string) {
  const r = await request(app)
    .post('/api/auth/login')
    .send({ email: identifier, password: 'password123' });
  return r;
}

async function loadZip(buffer: Buffer) {
  return JSZip.loadAsync(buffer);
}

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();

  await UserModel.create({
    publicId: newId(), fullName: 'Backup Admin', idNumber: 'BACKUPADMIN',
    email: 'backup.admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  await UserModel.create({
    publicId: newId(), fullName: 'Backup Staff', idNumber: 'BACKUPSTAFF',
    email: 'backup.staff@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
  });

  const now = new Date();
  const academicYear = `${now.getFullYear()}-${now.getFullYear() + 1}`;
  originalLabel = `1st Semester, AY ${academicYear}`;
  await SemesterModel.create({
    semesterId: newId(),
    term: '1ST',
    academicYear,
    label: originalLabel,
    startDate: new Date(now.getFullYear(), now.getMonth(), 1),
    endDate: new Date(now.getFullYear(), now.getMonth() + 6, 0, 23, 59, 59, 999),
    createdBy: 'TEST',
  });
  await SystemSettingModel.create({ key: 'labName', value: 'NSL Lab' });

  // A representative operational row, including sync metadata that a restore
  // must preserve untouched.
  await mongoose.connection.db!.collection('equipment').insertOne({
    _id: new mongoose.Types.ObjectId(),
    equipmentId: newId(),
    code: 'EQ-0001',
    name: 'Round-trip microscope',
    active: true,
    dirty: true,
    syncUpdatedAt: 123,
    units: [],
  });

  adminToken = (await login('backup.admin@labtrack.local')).body.data.token;
  staffToken = (await login('backup.staff@labtrack.local')).body.data.token;
});

afterAll(async () => {
  await mongoose.disconnect();
});

describe('offline backup and restore', () => {
  test('ADMIN downloads a ZIP with every collection', async () => {
    const r = await request(app)
      .get('/api/backup/download')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);

    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/zip');
    expect(r.headers['content-disposition']).toContain('labtrack-backup');
    expect(r.headers['cache-control']).toBe('no-store');
    backup = r.body as Buffer;
    expect(backup.subarray(0, 2).toString()).toBe('PK');

    const zip = await loadZip(backup);
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect(manifest.format).toBe('labtrack-backup');
    expect(manifest.formatVersion).toBe(1);

    for (const entry of ALL_COLLECTIONS) {
      expect(zip.file(`${entry.name}.json`)).not.toBeNull();
      const count = await mongoose.connection.db!.collection(entry.name).countDocuments();
      // The download request records its own audit entry after the snapshot,
      // so that one collection is one row ahead of the ZIP.
      expect(manifest.counts[entry.name]).toBe(entry.name === 'auditlogs' ? count - 1 : count);
    }
  });

  test('STAFF cannot download or restore', async () => {
    const download = await request(app)
      .get('/api/backup/download')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(download.status).toBe(403);
    expect(download.body.error.code).toBe('FORBIDDEN');

    const restore = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ data: backup.toString('base64') });
    expect(restore.status).toBe(403);
  });

  test('restore puts the local database back', async () => {
    const db = mongoose.connection.db!;
    // Restore must leave the sync bookkeeping alone: it is deliberately not
    // part of the backup, and clearing it could make the next Atlas cycle
    // re-upload or re-pull the whole database.
    await db.collection('synccursors').insertOne({ _id: 'equipment' as never, cursor: 'unchanged' });
    await db.collection('syncqueue').insertOne({ operationId: 'op-1', entityType: 'equipment' });
    await db.collection('syncflags').insertOne({ _id: 'atlas-backfill:v1' as never, at: new Date() });

    await SystemSettingModel.deleteMany({});
    await SemesterModel.updateOne({}, { $set: { label: 'CHANGED' } });
    await mongoose.connection.db!.collection('equipment').deleteMany({});

    const r = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ data: backup.toString('base64') });

    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.data.total).toBeGreaterThan(0);

    expect(await SystemSettingModel.countDocuments({ key: 'labName' })).toBe(1);
    expect((await SemesterModel.findOne({}))!.label).toBe(originalLabel);

    const equipment = await mongoose.connection.db!.collection('equipment').findOne({ code: 'EQ-0001' });
    expect(equipment).not.toBeNull();
    expect(equipment!.dirty).toBe(true);
    expect(equipment!.syncUpdatedAt).toBe(123);

    expect(await db.collection('synccursors').countDocuments()).toBe(1);
    expect(await db.collection('syncqueue').countDocuments()).toBe(1);
    expect(await db.collection('syncflags').countDocuments()).toBe(1);
  });

  test('an invalid ZIP is rejected without changing data', async () => {
    const before = await UserModel.countDocuments();

    const r = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ data: Buffer.from('this is not a zip').toString('base64') });

    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('BACKUP_INVALID');
    expect(await UserModel.countDocuments()).toBe(before);
  });

  test('a backup without a usable administrator is rejected', async () => {
    const zip = await loadZip(backup);
    const users = JSON.parse(await zip.file('users.json')!.async('string'));
    const staffOnly = users.filter((user: { role?: string }) => user.role !== 'ADMIN');
    zip.file('users.json', JSON.stringify(staffOnly));

    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    manifest.counts.users = staffOnly.length;
    zip.file('manifest.json', JSON.stringify(manifest));

    const crafted = await zip.generateAsync({ type: 'nodebuffer' });
    const r = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ data: crafted.toString('base64') });

    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('BACKUP_UNUSABLE');
    expect(await UserModel.countDocuments({ role: 'ADMIN' })).toBe(1);
  });

  test('a failed write rolls the whole restore back', async () => {
    const zip = await loadZip(backup);
    const equipment = JSON.parse(await zip.file('equipment.json')!.async('string'));
    // Two documents with one _id make insertMany fail after the transaction has
    // already deleted the live rows; the transaction must abort and keep them.
    const duplicated = [equipment[0], { ...equipment[0] }];
    zip.file('equipment.json', JSON.stringify(duplicated));

    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    manifest.counts.equipment = duplicated.length;
    zip.file('manifest.json', JSON.stringify(manifest));

    const crafted = await zip.generateAsync({ type: 'nodebuffer' });
    const r = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ data: crafted.toString('base64') });

    expect(r.status).toBe(500);
    expect(r.body.error.code).toBe('BACKUP_RESTORE_FAILED');
    expect(await SystemSettingModel.countDocuments({ key: 'labName' })).toBe(1);
    expect(await mongoose.connection.db!.collection('equipment').countDocuments()).toBe(1);
  });
});
