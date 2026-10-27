import { MongoClient, type Db } from 'mongodb';
import {
  MigrationFailedError,
  SchemaTooNewError,
  runMigrations,
  type Migration,
} from '../src/migrations/runner';

function migrationUri(base: string): string {
  const url = new URL(base);
  url.pathname = '/labtrack_migrations_test';
  return url.toString();
}

const URI = migrationUri(process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test');

let client: MongoClient;
let db: Db;

beforeAll(async () => {
  client = new MongoClient(URI);
  await client.connect();
  db = client.db();
});

beforeEach(async () => {
  await db.dropDatabase();
});

afterAll(async () => {
  await db.dropDatabase().catch(() => {});
  await client.close();
});

const readMeta = () => db.collection('_appmeta').findOne({ _id: 'schema' as never });

describe('schema migrations', () => {
  test('records the baseline on a fresh database', async () => {
    await expect(runMigrations(db, [])).resolves.toBe(1);

    const meta = await readMeta();
    expect(meta?.version).toBe(1);
  });

  test('does not rewrite the marker on an unchanged database', async () => {
    await runMigrations(db, []);
    const before = await readMeta();

    await expect(runMigrations(db, [])).resolves.toBe(1);

    const after = await readMeta();
    expect(after?.updatedAt?.getTime()).toBe(before?.updatedAt?.getTime());
  });

  test('applies a migration once and skips it on the next boot', async () => {
    let runs = 0;
    const migration: Migration = {
      id: 2,
      description: 'create a marker document',
      async up(database) {
        runs += 1;
        await database
          .collection('widgets')
          .updateOne({ _id: 'one' as never }, { $set: { migrated: true } }, { upsert: true });
      },
    };

    await expect(runMigrations(db, [migration])).resolves.toBe(2);
    await expect(runMigrations(db, [migration])).resolves.toBe(2);

    expect(runs).toBe(1);
    expect((await readMeta())?.version).toBe(2);
    expect(await db.collection('widgets').countDocuments({ migrated: true })).toBe(1);
  });

  test('refuses data written by a newer app version', async () => {
    await db
      .collection('_appmeta')
      .insertOne({ _id: 'schema' as never, version: 9, updatedAt: new Date() });

    await expect(runMigrations(db, [])).rejects.toBeInstanceOf(SchemaTooNewError);
    await expect(runMigrations(db, [])).rejects.toMatchObject({ code: 'SCHEMA_TOO_NEW' });
  });

  test('stops at the last good version and resumes after a failed migration', async () => {
    let secondRuns = 0;
    const first: Migration = { id: 2, description: 'first', async up() {} };
    const second: Migration = {
      id: 3,
      description: 'second',
      async up() {
        secondRuns += 1;
        if (secondRuns === 1) throw new Error('boom');
      },
    };

    await expect(runMigrations(db, [first, second])).rejects.toBeInstanceOf(MigrationFailedError);
    expect((await readMeta())?.version).toBe(2);

    await expect(runMigrations(db, [first, second])).resolves.toBe(3);
    expect(secondRuns).toBe(2);
  });

  test('rejects a gap in the migration sequence', async () => {
    await db
      .collection('_appmeta')
      .insertOne({ _id: 'schema' as never, version: 1, updatedAt: new Date() });

    const third: Migration = { id: 3, description: 'skips two', async up() {} };
    await expect(runMigrations(db, [third])).rejects.toThrow(/predecessor 2/);
  });

  test('rejects duplicate or reserved migration ids before touching data', async () => {
    const duplicate: Migration[] = [
      { id: 2, description: 'one', async up() {} },
      { id: 2, description: 'two', async up() {} },
    ];
    await expect(runMigrations(db, duplicate)).rejects.toThrow(/Duplicate migration id 2/);

    await expect(
      runMigrations(db, [{ id: 1, description: 'baseline', async up() {} }]),
    ).rejects.toThrow(/>= 2/);
    expect(await readMeta()).toBeNull();
  });

  test('rejects an invalid stored schema version', async () => {
    await db
      .collection('_appmeta')
      .insertOne({ _id: 'schema' as never, version: 0, updatedAt: new Date() });

    await expect(runMigrations(db, [])).rejects.toThrow(/schema marker is invalid/);
  });
});
