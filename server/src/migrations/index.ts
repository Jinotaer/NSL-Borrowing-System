import type { Migration } from './runner';

// One entry per shipped data change. The highest id is the schema version, so
// adding migration 2 is the version bump. Never edit, reorder, or reuse an id
// that has already shipped - an installed app may have applied it.
//
// Migrations receive the raw driver, not Mongoose models: models always describe
// the new shape and would hide the old documents. Every migration must be safe
// to run twice. If it changes synced records, also set `dirty: true` and
// `syncUpdatedAt` so the cloud copy is refreshed.
export const migrations: Migration[] = [
  // {
  //   id: 2,
  //   description: 'Rename User.username to idNumber',
  //   async up(db) {
  //     await db.collection('users').updateMany(
  //       { username: { $exists: true }, idNumber: { $exists: false } },
  //       { $rename: { username: 'idNumber' } },
  //     );
  //   },
  // },
];
