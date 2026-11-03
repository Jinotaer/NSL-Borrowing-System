import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import {
  configureSync,
  resetSyncStateForTests,
  stopSyncScheduler,
  syncNow,
} from '../src/sync/engine';

const LOCAL_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const ATLAS_URI = LOCAL_URI.replace(/\/[^/]+$/, '/labtrack_test_atlas');

if (!/labtrack_test\b/.test(LOCAL_URI) || !/labtrack_test_atlas$/.test(ATLAS_URI)) {
  throw new Error(`Refusing to run destructive sync tests against ${LOCAL_URI}`);
}

describe('Atlas duplicate identity guard', () => {
  let atlas: MongoClient;

  beforeAll(async () => {
    await mongoose.connect(LOCAL_URI);
    await mongoose.connection.dropDatabase();

    atlas = new MongoClient(ATLAS_URI, { serverSelectionTimeoutMS: 2_000 });
    await atlas.connect();
    await atlas.db().dropDatabase();

    const now = Date.now();
    // Reproduces the reported failure: Atlas already owns "Chemistry" under a
    // different syncId, protected by the same collation index as production.
    await atlas.db().collection('apparatuscategories').createIndex(
      { name: 1 },
      { unique: true, collation: { locale: 'en', strength: 2 } },
    );
    await atlas.db().collection('apparatuscategories').insertOne({
      _id: 'atlas-category' as never,
      categoryId: 'atlas-category-id',
      name: 'Chemistry',
      codePrefix: 'CA',
      active: true,
      updatedAt: now - 60_000,
      deleted: false,
      serverUpdatedAt: new Date(now - 60_000),
    });

    const local = mongoose.connection.db!;
    await local.collection('apparatuscategories').insertOne({
      _id: new mongoose.Types.ObjectId(),
      categoryId: 'local-category-id',
      name: 'chemistry',
      codePrefix: 'CA',
      active: true,
      syncId: 'local-category-sync',
      syncUpdatedAt: now,
      dirty: true,
      deleted: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    await local.collection('apparatus').insertOne({
      _id: new mongoose.Types.ObjectId(),
      apparatusId: 'local-apparatus',
      code: 'CA-0001',
      categoryId: 'local-category-id',
      category: 'chemistry',
      trackingMethod: 'QUANTITY',
      name: 'Beaker',
      group: {
        groupId: 'local-group',
        code: 'CA-0001',
        quantities: {
          pending: 0,
          available: 1,
          borrowed: 0,
          damaged: 0,
          maintenance: 0,
          missing: 0,
          retired: 0,
        },
        semesterSnapshots: [],
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
      syncId: 'local-apparatus-sync',
      syncUpdatedAt: now,
      dirty: true,
      deleted: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    await local.collection('equipment').insertOne({
      _id: new mongoose.Types.ObjectId(),
      equipmentId: 'local-equipment',
      code: 'EQ-0001',
      name: 'Balance',
      categoryId: 'local-category-id',
      units: [],
      active: true,
      syncId: 'local-equipment-sync',
      syncUpdatedAt: now,
      dirty: true,
      deleted: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
  }, 30_000);

  afterAll(async () => {
    stopSyncScheduler();
    await atlas.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('adopts the Atlas category id and rewrites local references', async () => {
    configureSync({ enabled: true, atlasUri: ATLAS_URI, requestTimeoutMs: 2_000 });
    resetSyncStateForTests();

    const status = await syncNow('manual');

    expect(status.lastError).toBeNull();
    expect(status.phase).toBe('DONE');
    expect(await atlas.db().collection('apparatuscategories').countDocuments()).toBe(1);

    const localCategory = await mongoose.connection
      .collection('apparatuscategories')
      .findOne({});
    expect(localCategory?.syncId).toBe('atlas-category');
    expect(localCategory?.categoryId).toBe('atlas-category-id');
    expect(localCategory?.dirty).toBe(false);

    const apparatus = await mongoose.connection.collection('apparatus').findOne({});
    expect(apparatus?.categoryId).toBe('atlas-category-id');
    const equipment = await mongoose.connection.collection('equipment').findOne({});
    expect(equipment?.categoryId).toBe('atlas-category-id');

    const atlasApparatus = await atlas.db()
      .collection('apparatus')
      .findOne({ _id: 'local-apparatus-sync' as never });
    expect(atlasApparatus?.categoryId).toBe('atlas-category-id');
  });

  it('adopts account, setting and counter identities, keeping the higher sequence', async () => {
    const now = Date.now();
    const local = mongoose.connection.db!;
    const newer = now + 5_000;

    await atlas.db().collection('users').createIndex({ idNumber: 1 }, { unique: true });
    await atlas.db().collection('users').insertOne({
      _id: 'atlas-user' as never,
      publicId: 'remote-public-id',
      idNumber: 'EMP-001',
      fullName: 'Remote Name',
      passwordHash: 'remote-hash',
      role: 'ADMIN',
      active: true,
      updatedAt: now,
      deleted: false,
      serverUpdatedAt: new Date(now),
    });
    await atlas.db().collection('systemsettings').insertOne({
      _id: 'atlas-setting' as never,
      key: 'loanDays',
      value: 7,
      updatedAt: now,
      deleted: false,
      serverUpdatedAt: new Date(now),
    });
    await atlas.db().collection('counters').insertOne({
      _id: 'atlas-counter' as never,
      localId: 'EQ',
      seq: 10,
      updatedAt: now,
      deleted: false,
      serverUpdatedAt: new Date(now),
    });

    await local.collection('users').insertOne({
      _id: new mongoose.Types.ObjectId(),
      publicId: 'local-public-id',
      idNumber: 'EMP-001',
      fullName: 'Local Name',
      passwordHash: 'local-hash',
      role: 'ADMIN',
      active: true,
      syncId: 'local-user-sync',
      syncUpdatedAt: newer,
      dirty: true,
      deleted: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    await local.collection('systemsettings').insertOne({
      _id: new mongoose.Types.ObjectId(),
      key: 'loanDays',
      value: 5,
      syncId: 'local-setting-sync',
      syncUpdatedAt: newer,
      dirty: true,
      deleted: false,
      updatedAt: new Date(now),
    });
    await local.collection('counters').insertOne({
      _id: 'EQ' as never,
      seq: 3,
      syncId: 'local-counter-sync',
      syncUpdatedAt: newer,
      dirty: true,
      deleted: false,
    });

    resetSyncStateForTests();
    const status = await syncNow('manual');

    expect(status.lastError).toBeNull();
    expect(await atlas.db().collection('users').countDocuments()).toBe(1);
    expect(await atlas.db().collection('systemsettings').countDocuments()).toBe(1);
    expect(await atlas.db().collection('counters').countDocuments()).toBe(1);

    expect((await local.collection('users').findOne({}))?.syncId).toBe('atlas-user');
    expect((await local.collection('systemsettings').findOne({}))?.syncId).toBe('atlas-setting');
    const counter = await local.collection('counters').findOne({ _id: 'EQ' as never });
    expect(counter?.syncId).toBe('atlas-counter');
    expect(counter?.seq).toBe(10);
    expect(counter?.dirty).toBe(false);
  });
});
