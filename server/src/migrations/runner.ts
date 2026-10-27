import type { Db } from 'mongodb';

export interface Migration {
  id: number;
  description: string;
  up(db: Db): Promise<void>;
}

interface SchemaMeta {
  _id: string;
  version?: number;
  updatedAt?: Date;
}

// Raised when this build is older than the data it was asked to open. The app
// must stop rather than let an old mongod/code touch a newer layout.
export class SchemaTooNewError extends Error {
  readonly code = 'SCHEMA_TOO_NEW';

  constructor(dataVersion: number, appVersion: number) {
    super(
      `The local database was created by a newer version of the app ` +
        `(data version ${dataVersion}; this build supports ${appVersion}).`,
    );
    this.name = 'SchemaTooNewError';
  }
}

export class MigrationFailedError extends Error {
  readonly code = 'MIGRATION_FAILED';

  constructor(migration: Migration, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`Data migration ${migration.id} (${migration.description}) failed: ${detail}`);
    this.name = 'MigrationFailedError';
    (this as Error & { cause?: unknown }).cause = cause;
  }
}

function targetVersion(migrations: Migration[]): number {
  return migrations.reduce((max, migration) => Math.max(max, migration.id), 1);
}

function validate(migrations: Migration[]): void {
  const ids = new Set<number>();
  for (const migration of migrations) {
    if (!Number.isInteger(migration.id) || migration.id < 2) {
      throw new Error(`Migration id must be an integer >= 2 (id 1 is the baseline); got ${migration.id}`);
    }
    if (ids.has(migration.id)) {
      throw new Error(`Duplicate migration id ${migration.id}`);
    }
    ids.add(migration.id);
  }
}

async function readMeta(db: Db): Promise<SchemaMeta | null> {
  return db.collection<SchemaMeta>('_appmeta').findOne({ _id: 'schema' });
}

async function stamp(db: Db, version: number): Promise<void> {
  await db.collection<SchemaMeta>('_appmeta').updateOne(
    { _id: 'schema' },
    { $set: { version, updatedAt: new Date() } },
    { upsert: true },
  );
}

/**
 * Runs pending migrations in order, before the API starts listening.
 *
 * The target version is derived from the highest migration id, so adding a
 * migration is the version bump. A missing `_appmeta` document is treated as
 * version 1: both fresh installs and installs created before versioning existed
 * are at the baseline. Each successful step is stamped immediately, so a crash
 * resumes from the last completed migration rather than replaying all of them.
 */
export async function runMigrations(db: Db, migrations: Migration[]): Promise<number> {
  validate(migrations);

  const target = targetVersion(migrations);
  const meta = await readMeta(db);
  let from = meta?.version ?? 1;

  if (!Number.isInteger(from) || from < 1) {
    throw new Error(`The local database schema marker is invalid (version ${String(from)})`);
  }
  if (from > target) {
    throw new SchemaTooNewError(from, target);
  }

  for (const migration of [...migrations].sort((a, b) => a.id - b.id)) {
    if (migration.id <= from) continue;
    if (migration.id !== from + 1) {
      throw new Error(
        `Migration ${migration.id} is missing predecessor ${from + 1}; migration ids must be contiguous`,
      );
    }

    try {
      await migration.up(db);
      await stamp(db, migration.id);
    } catch (error) {
      throw new MigrationFailedError(migration, error);
    }
    from = migration.id;
  }

  // Fresh install or the first run of a version-aware build: record the
  // baseline even when there is nothing to migrate.
  if (!meta) await stamp(db, target);

  return target;
}
