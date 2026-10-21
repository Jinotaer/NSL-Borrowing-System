import mongoose from 'mongoose';
import { configureSync, syncNow, stopSyncScheduler } from '../src/sync/engine';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';

if (!/labtrack_test\b/.test(URI)) {
  throw new Error(`Refusing to run destructive sync tests against ${URI}`);
}

describe('sync engine persisted state', () => {
  beforeAll(async () => {
    await mongoose.connect(URI);
    await mongoose.connection.dropDatabase();
    await mongoose.connection.collection('syncstate').insertOne({
      _id: 'global' as never,
      online: false,
      syncing: false,
      phase: 'IDLE',
      lastSync: 123,
      conflicts: 0,
    });
  });

  afterAll(async () => {
    stopSyncScheduler();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('rehydrates state with _id without rewriting the immutable field', async () => {
    configureSync({
      enabled: true,
      url: 'http://127.0.0.1:9',
      token: 'test-device-token',
      intervalMs: 60_000,
      requestTimeoutMs: 500,
    });

    const status = await syncNow('manual');

    expect(status.phase).toBe('ERROR');
    const stored = await mongoose.connection
      .collection('syncstate')
      .findOne({ _id: 'global' as never });
    expect(stored?._id).toBe('global');
    expect(Number(stored?.lastAttempt)).toBeGreaterThan(0);
  });
});
