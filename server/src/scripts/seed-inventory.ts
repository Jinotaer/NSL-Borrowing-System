import mongoose from 'mongoose';
import { env } from '../config/env';
import { UserModel } from '../models/User';
import { EquipmentService } from '../services/EquipmentService';
import { ApparatusService } from '../services/ApparatusService';
import { ApparatusCategoryService } from '../services/ApparatusCategoryService';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';

interface EquipmentSeed {
  name: string;
  description: string;
  units: number;
}

interface ApparatusSeed extends EquipmentSeed {
  /** Must resolve against the controlled vocabulary; never free text. */
  category: string;
}

// Instruments and machines: things that measure or do work.
const EQUIPMENT: EquipmentSeed[] = [
  { name: 'Compound Microscope 40-1000x', description: 'Binocular compound microscope with mechanical stage', units: 6 },
  { name: 'Stereo Dissecting Microscope 20-40x', description: 'Binocular stereo microscope for dissection work', units: 4 },
  { name: 'Microcentrifuge 12,000 rpm', description: 'High-speed microcentrifuge for sample tubes', units: 3 },
  { name: 'Benchtop Autoclave 18L', description: 'Steam sterilizer for media and instruments', units: 1 },
  { name: 'Laboratory Incubator 53L', description: 'Constant-temperature incubator for cultures', units: 2 },
  { name: 'Vortex Mixer 3000 rpm', description: 'Variable-speed test tube vortex mixer', units: 5 },
  { name: 'Adjustable Micropipette 100-1000uL', description: 'Single-channel autoclavable micropipette', units: 12 },
  { name: 'Digital pH Meter', description: 'Portable pH meter with calibration buffers', units: 4 },
  { name: 'UV-Vis Spectrophotometer', description: 'Single-beam spectrophotometer with cuvettes', units: 1 },
  { name: 'Hot Plate with Magnetic Stirrer', description: 'Ceramic hot plate with magnetic stirrer', units: 5 },
  { name: 'Digital Analytical Balance 0.001g', description: 'Top-loading balance with draft shield', units: 2 },
  { name: 'Thermostatic Water Bath 6L', description: 'Digital water bath for heating samples', units: 2 },
  { name: 'Digital Stopwatch 1/100s', description: 'Handheld stopwatch for timing experiments', units: 8 },
  { name: 'Aneroid Barometer', description: 'Wall-mount barometer for weather labs', units: 2 },
];

// Containers, tools and shared stock, grouped by discipline so item codes use
// the category prefix (CA-0001, BA-0001, PA-0001, GL-0001).
const APPARATUS: ApparatusSeed[] = [
  // Chemistry
  { name: 'Glass Beaker 250 ml', description: 'Borosilicate beaker, low form', units: 30, category: 'Chemistry' },
  { name: 'Glass Beaker 100 ml', description: 'Borosilicate beaker, low form', units: 25, category: 'Chemistry' },
  { name: 'Erlenmeyer Flask 250 ml', description: 'Conical flask with side arm', units: 20, category: 'Chemistry' },
  { name: 'Graduated Cylinder 100 ml', description: 'Borosilicate cylinder with foot', units: 12, category: 'Chemistry' },
  { name: 'Test Tube 16x100 mm', description: 'Borosilicate test tube, round bottom', units: 60, category: 'Chemistry' },
  { name: 'Bunsen Burner with Gas Tubing', description: 'Brass barrel burner with rubber tubing', units: 10, category: 'Chemistry' },
  { name: 'Universal pH Test Strips vial/100', description: 'Universal indicator strips', units: 8, category: 'Chemistry' },
  { name: 'Filter Paper 110 mm box/100', description: 'Cellulose qualitative filter paper', units: 10, category: 'Chemistry' },
  // Biology
  { name: 'Petri Dish 90 mm sterile', description: 'Sterile polystyrene Petri dish', units: 40, category: 'Biology' },
  { name: 'Microscope Slides box/72', description: 'Ground glass slides, 72 per box', units: 10, category: 'Biology' },
  { name: 'Cover Slips 22 mm box/100', description: 'No. 1.5 cover slips', units: 10, category: 'Biology' },
  // Physics
  { name: 'Wooden Meter Stick 100 cm', description: 'Graduated metre rule', units: 15, category: 'Physics' },
  { name: 'Convex Lens 100 mm', description: 'Glass convex lens in storage case', units: 6, category: 'Physics' },
  { name: 'Equilateral Glass Prism 38 mm', description: 'Optical crown-glass prism for refraction labs', units: 6, category: 'Physics' },
  { name: 'Bar Magnet Pair (N/S)', description: 'Alnico bar magnet pair with keepers', units: 20, category: 'Physics' },
  { name: 'Spring Scale 5N/500g', description: 'Tubular spring balance for force labs', units: 10, category: 'Physics' },
  // Shared stock
  { name: 'Micropipette Tips 200 uL bag/1000', description: 'Universal fit tips', units: 15, category: 'General Laboratory' },
  { name: 'Nitrile Gloves (M) box/100', description: 'Powder-free nitrile gloves', units: 25, category: 'General Laboratory' },
];

async function main() {
  await mongoose.connect(env.LOCAL_MONGODB_URI);
  const admin = await UserModel.findOne({ role: 'ADMIN' });
  const actorId = admin?.publicId ?? 'seed-script';

  const existingEq = await EquipmentRepository.count({});
  const existingAp = await ApparatusRepository.count({});
  if (existingEq > 0 || existingAp > 0) {
    console.log(`Already seeded: equipment=${existingEq}, apparatus=${existingAp}. Nothing to do.`);
    console.log('To reseed from scratch, drop the equipment + apparatus collections (and counters) first.');
    await mongoose.disconnect();
    return;
  }

  // Categories are a controlled vocabulary, so the seed resolves a name to an
  // id instead of writing free text. A name that is not in the vocabulary is an
  // error: the seed refuses to guess a discipline.
  await ApparatusCategoryService.ensureSeeded();
  const categories = await ApparatusCategoryRepository.list({});
  const byName = new Map(categories.map((c) => [String(c.name).trim().toLowerCase(), c]));
  const resolveCategory = (entry: ApparatusSeed) => {
    const cat = byName.get(entry.category.trim().toLowerCase());
    if (!cat) {
      throw new Error(
        `"${entry.category}" (${entry.name}) is not an apparatus category. ` +
        `Known: ${[...byName.values()].map((c) => c.name).join(', ')}`,
      );
    }
    return cat.categoryId;
  };

  const seed = async <T extends { name: string; units: number }>(
    label: string,
    entries: T[],
    describe: (entry: T) => string,
    create: (entry: T) => Promise<any>,
    add: (catalog: any, count: number) => Promise<any>,
  ) => {
    console.log(`--- ${label} ---`);
    let items = 0;
    for (const entry of entries) {
      const catalog = await create(entry);
      await add(catalog, entry.units);
      items += entry.units;
      console.log(`  ${catalog.code}  ${describe(entry)}  (${entry.units} pieces)`);
    }
    return items;
  };

  const eqItems = await seed(
    'EQUIPMENT (instruments and machines)',
    EQUIPMENT,
    (e) => e.name,
    (e) => EquipmentService.create({ name: e.name, description: e.description }, actorId),
    (catalog, count) =>
      EquipmentService.addUnits(
        catalog.equipmentId,
        {
          count,
          serials: Array.from(
            { length: count },
            (_, i) => `${catalog.code}-SN-${String(i + 1).padStart(3, '0')}`,
          ),
        },
        actorId,
      ),
  );

  const apItems = await seed(
    'APPARATUS (containers and tools)',
    APPARATUS,
    (e) => `[${e.category}] ${e.name}`,
    async (e) => {
      const catalog = await ApparatusService.create(
        {
          name: e.name,
          description: e.description,
          categoryId: resolveCategory(e),
          initialQuantity: e.units,
        },
        actorId,
      );
      // Seed stock is already counted; do not leave a fresh demo database with
      // 18 groups stuck in pending verification.
      await ApparatusService.verifyOpening(catalog.apparatusId, { condition: 'GOOD' }, actorId);
      return catalog;
    },
    async (catalog) => catalog,
  );

  console.log(
    `\nDone: ${EQUIPMENT.length} equipment catalogs / ${eqItems} items (EQ-####), ` +
    `${APPARATUS.length} apparatus groups / ${apItems} pieces (one category-prefixed barcode per group).`,
  );
  console.log('Equipment serials are seeded as <catalog-code>-SN-### (e.g. EQG-0001-SN-001).');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
