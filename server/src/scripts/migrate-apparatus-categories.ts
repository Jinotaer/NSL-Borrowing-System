/**
 * One-time backfill for the apparatus category registry.
 *
 * Apparatus used to take free-text `category`. It now stores `categoryId`
 * pointing at a live ApparatusCategory row, with `category` kept as a name
 * snapshot. This script seeds the default categories when the collection is
 * empty and fills in `categoryId` (and `trackingMethod`, which is required and
 * new) on any apparatus document that is missing them.
 *
 * Idempotent: run it as often as you like. Anything it cannot resolve is
 * reported rather than guessed, because guessing a category is how a registry
 * quietly becomes meaningless.
 *
 *   npm run migrate:categories
 */
import mongoose from 'mongoose';
import { connectLocalMongo, disconnectMongo } from '../config/database';
import { ApparatusModel } from '../models/Apparatus';
import { ApparatusCategoryService } from '../services/ApparatusCategoryService';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';

async function main() {
  await connectLocalMongo();

  const seeded = await ApparatusCategoryService.ensureSeeded();
  console.log(
    seeded.seeded
      ? `Seeded ${seeded.count} default categories.`
      : `Categories already present (${seeded.count}); backfilled ${seeded.backfilled} barcode prefixes.`,
  );

  const all = await ApparatusCategoryRepository.list({});
  const byName = new Map(all.map((c) => [c.name.toLowerCase(), c]));

  const catalogs = await ApparatusModel.find({});
  let patched = 0;
  const unresolved: string[] = [];

  for (const doc of catalogs) {
    if (doc.categoryId && doc.trackingMethod) continue;

    const match = doc.category
      ? byName.get(String(doc.category).trim().toLowerCase())
      : undefined;

    if (!match) {
      unresolved.push(`${doc.code} "${doc.name}" -> category "${doc.category ?? '(none)'}"`);
      continue;
    }

    doc.categoryId = match.categoryId;
    // Free-text catalogs predate the choice, and everything registered so far
    // minted per-unit codes, so INDIVIDUAL is the truthful default.
    doc.trackingMethod = 'INDIVIDUAL';
    await doc.save();
    patched += 1;
  }

  console.log(`Backfilled ${patched} of ${catalogs.length} apparatus catalogs.`);

  if (unresolved.length > 0) {
    console.log('\nCould not resolve these. Add the category, then re-run:');
    for (const line of unresolved) console.log(`  - ${line}`);
    console.log('\nCategories available now:');
    for (const c of all) console.log(`  ${c.codePrefix ?? '--'}  ${c.categoryId}  ${c.name}`);
  }

  await mongoose.connection.close();
}

main()
  .then(() => disconnectMongo())
  .catch(async (e) => {
    console.error('Migration failed:', e);
    process.exitCode = 1;
    await mongoose.connection.close().catch(() => {});
  });