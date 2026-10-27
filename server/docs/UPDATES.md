# App updates and local data

The packaged app updates by running the new installer over the old one. Program
files are replaced; the database stays under `%APPDATA%\NSL Borrowing System`
(or the legacy `%APPDATA%\labtrack-client` when that is where the data lives).

## What the app does on the first launch after an update

1. If the recorded app version differs from the running one, it stops a leftover
   `mongod` and copies `mongodb/`, `mongod-port.json`, `version.json`, and
   `cloud-settings.json` into `backups/from-<old version>-<timestamp>/`. The last
   two copies are kept.
2. It starts `mongod`, then the server.
3. The server reads the schema version from the `_appmeta` collection.
   - Newer than this build: startup stops; install the newer app again.
   - Older: pending migrations run in order before the API opens.
   - The same: nothing to do.
4. Only after the server is running does the app record `version.json`. A failed
   start leaves the old marker, so the next attempt reuses the same pre-upgrade
   copy instead of overwriting it.

Failed migrations stop the app with a dialog containing the backup path. Starting
the app again retries the pending migration. Nothing is auto-restored, because
records entered after the backup would be lost.

## Restoring a backup

1. Close the app completely.
2. Rename the current `mongodb` folder aside (do not delete it).
3. Copy `mongodb/`, `mongod-port.json`, `version.json`, and
   `cloud-settings.json` from the backup folder back into
   `%APPDATA%\NSL Borrowing System`.
4. Start the app. If it was a downgrade, install the matching older version first.

## Adding a schema change (developers)

Migrations live in `server/src/migrations/index.ts`. The highest id is the schema
version, so adding migration `2` bumps the schema to `2` automatically.

```ts
{
  id: 2,
  description: 'Rename User.username to idNumber',
  async up(db) {
    await db.collection('users').updateMany(
      { username: { $exists: true }, idNumber: { $exists: false } },
      { $rename: { username: 'idNumber' } },
    );
  },
}
```

Rules:

- Use the raw Mongo driver, not Mongoose models. Models describe the new shape.
- Ids are contiguous: 2, 3, 4. Never reuse or edit an id that has shipped.
- Make each migration safe to run twice. A crash may rerun the last step.
- No down-migrations. The pre-update copy is the rollback.
- If the migration changes synced records, also set `dirty: true` and
  `syncUpdatedAt: Date.now()` so the cloud copy refreshes.
- Add a test with old-shape data, run the migration, assert the result.
- Bump the app version in `client/package.json` and `server/package.json` for the
  release that ships the migration.

The manual `migrate:*` scripts remain developer tools. A packaged app must never
require a terminal, so every shipped data change belongs in the migration list.

## Release check

- [ ] App version bumped
- [ ] New migration added (if any existing field/collection changed)
- [ ] Migration test passes against old-shape data
- [ ] `server` tests, typecheck and build pass
- [ ] `client` tests, typecheck and build pass
- [ ] Installer tested on a spare PC with a copy of the real data
