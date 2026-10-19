/**
 * One-time cleanup after opening-stock verification was removed.
 *
 * Units used to be minted as PENDING_VERIFICATION until an administrator signed
 * off the opening count. Stock is now lendable immediately, so any unit still
 * sitting on that legacy status is published to AVAILABLE and the obsolete
 * openingStock metadata is dropped.
 *
 * Idempotent: run it as often as you like.
 *
 *   npm run migrate:publish-pending
 */
import mongoose from 'mongoose';
import { connectLocalMongo, disconnectMongo } from '../config/database';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';

async function publish(model: typeof EquipmentModel | typeof ApparatusModel, label: string) {
  const collection = model.collection;

  const units = await collection.updateMany(
    { 'units.status': 'PENDING_VERIFICATION' },
    { $set: { 'units.$[unit].status': 'AVAILABLE' } },
    { arrayFilters: [{ 'unit.status': 'PENDING_VERIFICATION' }] },
  );

  const stock = await collection.updateMany(
    { openingStock: { $exists: true } },
    { $unset: { openingStock: '' } },
  );

  console.log(
    `${label}: published ${units.modifiedCount} catalog(s) with pending units; ` +
      `cleared openingStock on ${stock.modifiedCount} catalog(s).`,
  );
}

async function main() {
  await connectLocalMongo();
  await publish(EquipmentModel, 'equipment');
  await publish(ApparatusModel, 'apparatus');
}

main()
  .then(() => disconnectMongo())
  .catch(async (e) => {
    console.error('Publish-pending migration failed:', e);
    process.exitCode = 1;
    await mongoose.connection.close().catch(() => {});
  });
