import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { configureSync, restoreFromAtlas, stopSyncScheduler } from '../src/sync/engine';
import { UserModel } from '../src/models/User';
import { CounterModel } from '../src/models/Counter';
import { SystemSettingModel } from '../src/models/SystemSetting';
import { SemesterModel } from '../src/models/Semester';

const LOCAL_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const ATLAS_URI = LOCAL_URI.replace(/\/[^/]+$/, '/labtrack_test_atlas');

if (!/labtrack_test\b/.test(LOCAL_URI) || !/labtrack_test_atlas$/.test(ATLAS_URI)) {
  throw new Error(`Refusing to run destructive sync tests against ${LOCAL_URI}`);
}

describe('restore from Atlas', () => {
  let atlas: MongoClient;

  beforeAll(async () => {
    await mongoose.connect(LOCAL_URI);
    await mongoose.connection.dropDatabase();

    atlas = new MongoClient(ATLAS_URI, { serverSelectionTimeoutMS: 2_000 });
    await atlas.connect();
    await atlas.db().dropDatabase();

    const serverUpdatedAt = new Date();
    type WireRow = { _id: string; [key: string]: unknown };
    await atlas.db().collection<WireRow>('users').insertMany([
      // Gateway-era backup: no password hash, so it must never win the restore.
      {
        _id: 'sync-user-old', publicId: 'pub-old', idNumber: 'EMP-001', fullName: 'Old Admin',
        role: 'ADMIN', active: true, updatedAt: 100, deleted: false, serverUpdatedAt,
      },
      {
        _id: 'sync-user-new', publicId: 'pub-restored', idNumber: 'EMP-001', fullName: 'Restored Admin',
        role: 'ADMIN', active: true, passwordHash: 'hash-from-backup', updatedAt: 200,
        deleted: false, serverUpdatedAt,
      },
      {
        _id: 'sync-user-staff', publicId: 'pub-staff', idNumber: 'EMP-002', fullName: 'Restored Staff',
        role: 'STAFF', active: true, passwordHash: 'hash-staff', updatedAt: 150,
        deleted: false, serverUpdatedAt,
      },
    ]);
    await atlas.db().collection<WireRow>('counters').insertOne({
      _id: 'sync-counter', localId: 'borrow_transaction', seq: 12,
      updatedAt: 100, deleted: false, serverUpdatedAt,
    });
    // Two backups of the same setting: restore must keep the newest value.
    await atlas.db().collection<WireRow>('systemsettings').insertMany([
      { _id: 'sync-setting-old', key: 'loanDays', value: 3, updatedAt: 100, deleted: false, serverUpdatedAt },
      { _id: 'sync-setting-new', key: 'loanDays', value: 7, updatedAt: 200, deleted: false, serverUpdatedAt },
    ]);

    await UserModel.create({
      publicId: 'pub-local', idNumber: 'EMP-999', fullName: 'Local Setup Admin',
      passwordHash: 'local-hash', role: 'ADMIN', active: true,
    });
    await CounterModel.create({ _id: 'borrow_transaction', seq: 3 });
    await SemesterModel.create({
      semesterId: 'SY-LOCAL', term: '1ST', academicYear: '2026-2027',
      label: 'Local Semester', startDate: new Date('2026-08-01'),
      endDate: new Date('2026-12-20'), createdBy: 'pub-local',
    });
    await mongoose.connection.collection<{ _id: string; cursor: string }>('synccursors').insertOne({ _id: 'equipment', cursor: 'stale' });
  }, 30_000);

  afterAll(async () => {
    stopSyncScheduler();
    await atlas.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('requires an Atlas connection string', async () => {
    configureSync({ atlasUri: '', url: '', token: '' });
    await expect(restoreFromAtlas()).rejects.toThrow(/connection string/i);
  });

  it('replaces account data, restores counters, and keeps local data Atlas does not have', async () => {
    configureSync({ enabled: true, atlasUri: ATLAS_URI, requestTimeoutMs: 2_000 });

    const summary = await restoreFromAtlas();

    expect(summary.restored.users).toBe(2);
    expect(summary.restored.counters).toBe(1);
    expect(summary.restored.systemsettings).toBe(1);

    const users = await UserModel.find().select('+passwordHash').lean();
    expect(users).toHaveLength(2);
    const admin = await UserModel.findOne({ idNumber: 'EMP-001' }).select('+passwordHash').lean();
    expect(admin?.fullName).toBe('Restored Admin');
    expect(admin?.passwordHash).toBe('hash-from-backup');

    // Counters keep their string identity so nextSequence() finds them.
    const counter = await CounterModel.findById('borrow_transaction').lean();
    expect(counter?.seq).toBe(12);

    // Atlas had no semesters, so the local calendar must survive.
    expect(await SemesterModel.countDocuments({ semesterId: 'SY-LOCAL' })).toBe(1);
    expect(await SystemSettingModel.countDocuments()).toBe(1);
    expect((await SystemSettingModel.findOne({ key: 'loanDays' }).lean())?.value).toBe(7);
    expect(await mongoose.connection.collection('synccursors').countDocuments()).toBe(0);
  });
});
