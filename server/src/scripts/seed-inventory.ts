// Usage: npx ts-node src/scripts/seed-inventory.ts
// Seeds two independent registries, matching how a lab actually talks about them:
//   EQUIPMENT  = instruments and machines   -> catalog EQG-####, items EQ-####
//   APPARATUS  = containers and tools       -> catalog APPG-####, items APP-####
// The app registers equipment one item at a time (each with a serial) and
// apparatus in batches. The seed calls the services directly so it can create
// each catalog and then mint the sample stock; equipment serials are generated
// from the catalog code, so they are unique by construction.
// Idempotent: stops early if either registry already has rows.
// Requires the single-node replica set, because create() runs in a transaction.
import mongoose from 'mongoose';
import { env } from '../config/env';
import { UserModel } from '../models/User';
import { EquipmentService } from '../services/EquipmentService';
import { ApparatusService } from '../services/ApparatusService';
import { ApparatusCategoryService } from '../services/ApparatusCategoryService';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';

interface SeedEntry {
  name: string;
  description: string;
  units: number;
  category?: string;
}

const EQUIPMENT: SeedEntry[] = [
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
  { name: 'Bar Magnet Pair (N/S)', description: 'Alnico bar magnet pair with keepers', units: 20 },
  { name: 'Spring Scale 5N/500g', description: 'Tubular spring balance for force labs', units: 10 },
  { name: 'Digital Stopwatch 1/100s', description: 'Handheld stopwatch for timing experiments', units: 8 },
  { name: 'Aneroid Barometer', description: 'Wall-mount barometer for weather labs', units: 2 },
];

const APPARATUS: SeedEntry[] = [
  { name: 'Glass Beaker 250 ml', description: 'Borosilicate beaker, low form', units: 30, category: 'Chemistry' },
  { name: 'Glass Beaker 100 ml', description: 'Borosilicate beaker, low form', units: 25 },
  { name: 'Erlenmeyer Flask 250 ml', description: 'Conical flask with side arm', units: 20 },
  { name: 'Graduated Cylinder 100 ml', description: 'Borosilicate cylinder with foot', units: 12 },
  { name: 'Test Tube 16x100 mm', description: 'Borosilicate test tube, round bottom', units: 60 },
  { name: 'Petri Dish 90 mm sterile', description: 'Sterile polystyrene Petri dish', units: 40 },
  { name: 'Microscope Slides box/72', description: 'Ground glass slides, 72 per box', units: 10 },
  { name: 'Cover Slips 22 mm box/100', description: 'No. 1.5 cover slips', units: 10 },
  { name: 'Micropipette Tips 200 uL bag/1000', description: 'Universal fit tips', units: 15 },
  { name: 'Nitrile Gloves (M) box/100', description: 'Powder-free nitrile gloves', units: 25 },
  { name: 'Universal pH Test Strips vial/100', description: 'Universal indicator strips', units: 8 },
  { name: 'Filter Paper 110 mm box/100', description: 'Cellulose qualitative filter paper', units: 10 },
  { name: 'Wooden Meter Stick 100 cm', description: 'Graduated metre rule', units: 15 },
  { name: 'Convex Lens 100 mm', description: 'Glass convex lens in storage case', units: 6 },
  { name: 'Equilateral Glass Prism 38 mm', description: 'Optical crown-glass prism for refraction labs', units: 6 },
  { name: 'Bunsen Burner with Gas Tubing', description: 'Brass barrel burner with rubber tubing', units: 10 },
];

async function main() {
  await mongoose.connect(env.LOCAL_MONGODB_URI);
  const admin = await UserModel.findOne({ role: 'ADMIN' });
  const actorId = admin?.publicId ?? 'seed-script';

  const existingEq = await EquipmentRepository.count({});
  const existingAp = await ApparatusRepository.count({});
  if (existingEq > 0 || existingAp > 0) {
    console.log(`Already seeded: equipment=${existingEq}, apparatus=${existingAp}. Nothing to do.`);
    console.log('To reseed from scratch, drop the equipment + apparatus collections first.');
    await mongoose.disconnect();
    return;
  }

  const run = async (
    label: string,
    entries: SeedEntry[],
    create: (e: any, actor: string) => Promise<any>,
    add: (id: string, count: number, actor: string, catalogCode: string) => Promise<any>,
  ) => {
    console.log(`--- ${label} ---`);
    let items = 0;
    for (const entry of entries) {
      const catalog: any = await create(
        {
          name: entry.name,
          description: entry.description,
          ...(entry.category ? { category: entry.category } : {}),
        },
        actorId,
      );
      const units: any[] = await add(
        catalog.equipmentId ?? catalog.apparatusId,
        entry.units,
        actorId,
        catalog.code,
      );
      items += units.length;
      console.log(`${catalog.code}  ${entry.name}  (${units.length} items)`);
    }
    return items;
  };

  // Categories are a controlled vocabulary now, so the seed resolves a name to an
  // id instead of writing free text. Missing names are reported, never invented.
  await ApparatusCategoryService.ensureSeeded();
  const categories = await ApparatusCategoryRepository.list({});
  const byName = new Map(categories.map((c) => [String(c.name).toLowerCase(), c]));
  const resolveCategory = (name?: string) => {
    const wanted = (name ?? 'General Laboratory').toLowerCase();
    const cat = byName.get(wanted) ?? byName.get('general laboratory');
    if (!cat) {
      throw new Error(
        `No apparatus category named "${name}". Add it first: POST /api/apparatus-categories`,
      );
    }
    return cat.categoryId;
  };

  const eqItems = await run(
    'EQUIPMENT (instruments and machines)',
    EQUIPMENT,
    (e, actor) => EquipmentService.create(e, actor),
    (id, count, actor, code) =>
      EquipmentService.addUnits(
        id,
        {
          count,
          serials: Array.from(
            { length: count },
            (_, i) => `${code}-SN-${String(i + 1).padStart(3, '0')}`,
          ),
        },
        actor,
      ),
  );

  const apItems = await run(
    'APPARATUS (containers and tools)',
    APPARATUS,
    (e, actor) => ApparatusService.create({ ...e, categoryId: resolveCategory(e.category) }, actor),
    (id, count, actor) => ApparatusService.addUnits(id, { count }, actor),
  );

  console.log(
    `\nDone: ${EQUIPMENT.length} equipment catalogs / ${eqItems} items (EQ-####), ` +
    `${APPARATUS.length} apparatus catalogs / ${apItems} items (APP-####).`,
  );
  console.log('Equipment serials are seeded as <catalog-code>-SN-### (e.g. EQG-0001-SN-001).');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
