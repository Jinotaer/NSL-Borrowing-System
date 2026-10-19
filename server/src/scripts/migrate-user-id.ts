/**
 * One-time backfill: User.username -> User.idNumber.
 *
 * The account identifier is now an institutional ID number (`idNumber`) instead
 * of a free-text username. This script renames the stored field, drops the old
 * `username_1` unique index and lets the schema build `idNumber_1` in its place.
 *
 * It is idempotent: a second run finds nothing to rename and only re-syncs the
 * indexes. Duplicate or missing identifiers are reported rather than guessed,
 * because two accounts silently sharing one login identity is unrecoverable.
 *
 * Run this BEFORE letting the new server handle traffic: until the old unique
 * index is gone, the second account created without a `username` is rejected by
 * it as a duplicate null.
 *
 *   npm run migrate:user-id
 */
import mongoose from 'mongoose';
import { connectLocalMongo, disconnectMongo } from '../config/database';
import { UserModel } from '../models/User';

async function main() {
  await connectLocalMongo();

  const users = (await UserModel.collection
    .find({})
    .project({ username: 1, idNumber: 1 })
    .toArray()) as { _id: unknown; username?: string; idNumber?: string }[];

  const seen = new Map<string, string[]>();
  const unresolved: string[] = [];

  for (const u of users) {
    const candidate = u.idNumber ?? u.username;
    if (!candidate || !candidate.trim()) {
      unresolved.push(String(u._id));
      continue;
    }
    const key = candidate.trim().toUpperCase();
    seen.set(key, [...(seen.get(key) ?? []), String(u._id)]);
  }

  const clashes = [...seen.entries()].filter(([, ids]) => ids.length > 1);

  if (unresolved.length > 0 || clashes.length > 0) {
    if (clashes.length > 0) {
      console.log('Refusing to rename: these accounts would share one ID number.');
      for (const [key, ids] of clashes) console.log(`  ${key}: ${ids.join(', ')}`);
    }
    if (unresolved.length > 0) {
      console.log(`Accounts with no username or idNumber: ${unresolved.join(', ')}`);
    }
    console.log('\nNothing was changed. Resolve these, then re-run.');
    process.exitCode = 1;
    return;
  }

  // Drop the legacy unique index BEFORE renaming: unsetting `username` would
  // otherwise leave every migrated doc with a null username, and the second one
  // would be rejected as a duplicate by the very index we are replacing.
  const legacyIndexes = (await UserModel.collection.indexes()).filter(
    (i) => i.key && Object.keys(i.key).length === 1 && (i.key as Record<string, unknown>).username === 1,
  );
  for (const idx of legacyIndexes) {
    if (idx.name) await UserModel.collection.dropIndex(idx.name);
  }
  console.log(
    legacyIndexes.length > 0
      ? `Dropped legacy index: ${legacyIndexes.map((i) => i.name).join(', ')}`
      : 'No legacy username index to drop.',
  );

  const renamed = await UserModel.collection.updateMany(
    { username: { $exists: true } },
    [
      {
        $set: {
          // Existing idNumber wins; only fall back to the legacy username.
          idNumber: { $ifNull: ['$idNumber', { $toUpper: { $trim: { input: '$username' } } }] },
        },
      },
      { $unset: 'username' },
    ],
  );

  // Drops username_1 (no longer in the schema) and builds idNumber_1 (unique).
  await UserModel.syncIndexes();

  console.log(`Renamed ${renamed.modifiedCount} of ${users.length} user(s) to idNumber.`);
  console.log('Indexes synced: username_1 dropped, idNumber_1 (unique) in place.');
}

main()
  .then(() => disconnectMongo())
  .catch(async (e) => {
    console.error('Migration failed:', e);
    process.exitCode = 1;
    await mongoose.connection.close().catch(() => {});
  });
