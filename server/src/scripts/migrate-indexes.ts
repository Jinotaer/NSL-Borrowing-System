/**
 * Re-sync catalog indexes after a schema change.
 *
 * Mongoose drops the collection's non-`_id` indexes and rebuilds them from the
 * schema. Run it once against an existing database after changing an index —
 * autoIndex will NOT replace an index whose key matches but whose options
 * changed (Mongo rejects it with IndexOptionsConflict), so the old definition
 * silently survives.
 *
 * Today that means replacing the plain `units.code_1` unique index with the
 * partial one (see models/Equipment.ts): without it, two catalogs with zero
 * units collide on a single `null` key.
 *
 * Run `npm run migrate:user-id` first if the User schema also changed — it
 * renames data and syncs the user indexes, which this script deliberately
 * does not touch.
 *
 *   npm run migrate:indexes
 */
import { connectLocalMongo, disconnectMongo } from '../config/database';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ApparatusCategoryModel } from '../models/ApparatusCategory';
import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { BorrowBatchModel } from '../models/BorrowBatch';

async function main() {
  await connectLocalMongo();

  const models = [
    ['equipment', EquipmentModel],
    ['apparatus', ApparatusModel],
    ['apparatus categories', ApparatusCategoryModel],
    ['borrowing transactions', BorrowingTransactionModel],
    ['borrow batches', BorrowBatchModel],
  ] as const;

  for (const [label, model] of models) {
    // Returns the names of the indexes it dropped; every schema index is ensured.
    const dropped = await model.syncIndexes();
    console.log(`${label}: dropped [${dropped.join(', ') || 'none'}], schema indexes ensured`);
  }
}

main()
  .then(() => disconnectMongo())
  .catch(async (e) => {
    console.error('Index migration failed:', e);
    process.exitCode = 1;
    await disconnectMongo().catch(() => {});
  });
