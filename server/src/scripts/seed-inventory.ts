import mongoose from 'mongoose';
import { env } from '../config/env';
import { UserModel } from '../models/User';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ChemicalModel, ChemicalForm } from '../models/Chemical';
import { EquipmentService } from '../services/EquipmentService';
import { ApparatusService } from '../services/ApparatusService';
import { ApparatusCategoryService } from '../services/ApparatusCategoryService';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';
import { ChemicalService } from '../services/ChemicalService';

interface EquipmentSeed {
  name: string;
  description: string;
  units: number;
}

interface ApparatusSeed extends EquipmentSeed {
  /** Must resolve against the controlled vocabulary; never free text. */
  category: string;
}

interface ChemicalSeed {
  name: string;
  specification?: string;
  form: ChemicalForm;
  packageLabel: string;
  /** Amount per package, in mL for liquids and g for powders. */
  packageSize: number;
  packageCount: number;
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
  { name: 'Rotary Evaporator 1L', description: 'Bench-top rotary evaporator with vacuum pump', units: 1 },
  { name: 'Muffle Furnace 4L', description: 'High-temperature furnace for ashing samples', units: 1 },
  { name: 'Refrigerated Centrifuge 6 x 50 mL', description: 'Benchtop refrigerated centrifuge with swing-out rotor', units: 1 },
  { name: 'Conductivity/TDS Meter', description: 'Handheld conductivity and TDS meter with probe', units: 3 },
  { name: 'Melting Point Apparatus', description: 'Digital melting point apparatus with capillary tubes', units: 2 },
  { name: 'Vacuum Filtration Pump', description: 'Oil-free vacuum pump for filtration setups', units: 2 },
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
  { name: 'Volumetric Flask 250 ml', description: 'Class A volumetric flask with stopper', units: 10, category: 'Chemistry' },
  { name: 'Burette 50 ml with Stand', description: 'Glass burette with PTFE stopcock and stand', units: 6, category: 'Chemistry' },
  // Biology
  { name: 'Petri Dish 90 mm sterile', description: 'Sterile polystyrene Petri dish', units: 40, category: 'Biology' },
  { name: 'Microscope Slides box/72', description: 'Ground glass slides, 72 per box', units: 10, category: 'Biology' },
  { name: 'Cover Slips 22 mm box/100', description: 'No. 1.5 cover slips', units: 10, category: 'Biology' },
  { name: 'Inoculating Loop', description: 'Reusable nichrome loop with insulated handle', units: 15, category: 'Biology' },
  { name: 'Test Tube Rack 20-hole', description: 'Wooden rack for 20 test tubes', units: 8, category: 'Biology' },
  { name: 'Dissecting Kit', description: 'Scalpel, scissors, forceps and probe set', units: 6, category: 'Biology' },
  { name: 'Specimen Jar with Lid 500 ml', description: 'Wide-mouth glass jar for specimens', units: 10, category: 'Biology' },
  { name: 'Hand Lens 10x', description: 'Folding magnifier for field and lab work', units: 12, category: 'Biology' },
  { name: 'Glass Stirring Rod 200 mm', description: 'Solid borosilicate stirring rod', units: 20, category: 'Biology' },
  { name: 'Wash Bottle 500 ml', description: 'Squeeze wash bottle with delivery tube', units: 10, category: 'Biology' },
  // Physics
  { name: 'Wooden Meter Stick 100 cm', description: 'Graduated metre rule', units: 15, category: 'Physics' },
  { name: 'Convex Lens 100 mm', description: 'Glass convex lens in storage case', units: 6, category: 'Physics' },
  { name: 'Equilateral Glass Prism 38 mm', description: 'Optical crown-glass prism for refraction labs', units: 6, category: 'Physics' },
  { name: 'Bar Magnet Pair (N/S)', description: 'Alnico bar magnet pair with keepers', units: 20, category: 'Physics' },
  { name: 'Spring Scale 5N/500g', description: 'Tubular spring balance for force labs', units: 10, category: 'Physics' },
  { name: 'Tuning Fork 512 Hz', description: 'Steel tuning fork for sound experiments', units: 8, category: 'Physics' },
  { name: 'Resistor Board 10 Ohm', description: 'Mounting board with 10-ohm resistor', units: 10, category: 'Physics' },
  { name: 'Connecting Wires set/10', description: 'Insulated banana-plug leads, set of 10', units: 12, category: 'Physics' },
  { name: 'Pulley Single Fixed', description: 'Single fixed pulley with clamp', units: 10, category: 'Physics' },
  { name: 'Inclined Plane with Protractor', description: 'Adjustable inclined plane with angle scale', units: 6, category: 'Physics' },
  // Shared stock
  { name: 'Micropipette Tips 200 uL bag/1000', description: 'Universal fit tips', units: 15, category: 'General Laboratory' },
  { name: 'Nitrile Gloves (M) box/100', description: 'Powder-free nitrile gloves', units: 25, category: 'General Laboratory' },
  { name: 'Test Tube Brush', description: 'Nylon brush for test tubes and flasks', units: 20, category: 'General Laboratory' },
  { name: 'Crucible with Lid 50 ml', description: 'Porcelain crucible with fitted lid', units: 10, category: 'General Laboratory' },
  { name: 'Mortar and Pestle 100 ml', description: 'Porcelain mortar and pestle', units: 8, category: 'General Laboratory' },
  { name: 'Weighing Boat 100 ml pack/100', description: 'Antistatic polystyrene weighing boats', units: 10, category: 'General Laboratory' },
  { name: 'Spatula Stainless Steel', description: 'Flat and scoop-ended laboratory spatula', units: 15, category: 'General Laboratory' },
  { name: 'Funnel Glass 100 mm', description: 'Borosilicate filter funnel', units: 12, category: 'General Laboratory' },
  { name: 'Reagent Bottle 500 ml Amber', description: 'Amber glass bottle with screw cap', units: 12, category: 'General Laboratory' },
  { name: 'Safety Goggles', description: 'Impact-resistant splash goggles', units: 20, category: 'General Laboratory' },
];

// A representative 20-item starter set from the laboratory's chemical list.
const CHEMICALS: ChemicalSeed[] = [
  { name: 'Acetone Pure', form: 'LIQUID', packageLabel: 'Bottle', packageSize: 500, packageCount: 4 },
  { name: '96% Ethanol', form: 'LIQUID', packageLabel: 'Bottle', packageSize: 500, packageCount: 6 },
  { name: '70% Isopropyl Alcohol', form: 'LIQUID', packageLabel: 'Bottle', packageSize: 500, packageCount: 6 },
  { name: 'Hydrochloric Acid', specification: 'AR', form: 'LIQUID', packageLabel: 'Bottle', packageSize: 500, packageCount: 4 },
  { name: 'Nitric acid', specification: 'AR', form: 'LIQUID', packageLabel: 'Bottle', packageSize: 500, packageCount: 2 },
  { name: 'Glacial Acetic Acid', specification: 'AR', form: 'LIQUID', packageLabel: 'Bottle', packageSize: 500, packageCount: 2 },
  { name: 'Sodium Hydroxide Pellets', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 3 },
  { name: 'Sodium Chloride', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 4 },
  { name: 'Cupric Sulfate Pentahydrate', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 2 },
  { name: 'Iron (II) Sulfate', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 2 },
  { name: 'Potassium Hydroxide Flakes', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 2 },
  { name: 'Sodium Hydrogen Carbonate', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 2 },
  { name: 'Sodium Carbonate', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 2 },
  { name: 'Iodine Crystal', specification: 'AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 100, packageCount: 2 },
  { name: 'Starch, AR', form: 'POWDER', packageLabel: 'Jar', packageSize: 500, packageCount: 2 },
  { name: 'Agarose', specification: 'Molecular biology grade', form: 'POWDER', packageLabel: 'Bottle', packageSize: 100, packageCount: 2 },
  { name: 'Nutrient Agar', specification: 'Microbiology', form: 'POWDER', packageLabel: 'Pack', packageSize: 500, packageCount: 3 },
  { name: 'Nutrient Broth', specification: 'Microbiology', form: 'POWDER', packageLabel: 'Pack', packageSize: 500, packageCount: 2 },
  { name: 'Phenolphthalein', specification: 'Indicator', form: 'POWDER', packageLabel: 'Bottle', packageSize: 100, packageCount: 2 },
  { name: 'Silver Nitrate', specification: 'AR', form: 'POWDER', packageLabel: 'Bottle', packageSize: 100, packageCount: 1 },
];

async function main() {
  await mongoose.connect(env.LOCAL_MONGODB_URI);
  const admin = await UserModel.findOne({ role: 'ADMIN' });
  const actorId = admin?.publicId ?? 'seed-script';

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

  // Every pass is additive and idempotent: an item already in the database is
  // left alone, so the seed can be re-run after a partial failure without
  // duplicating stock or burning new barcodes.
  let eqCreated = 0;
  let eqSkipped = 0;
  let eqUnits = 0;
  console.log('--- EQUIPMENT (instruments and machines) ---');
  for (const entry of EQUIPMENT) {
    if (await EquipmentModel.exists({ name: entry.name })) {
      eqSkipped += 1;
      console.log(`  skip     ${entry.name} (already exists)`);
      continue;
    }
    const catalog = await EquipmentService.create(
      { name: entry.name, description: entry.description },
      actorId,
    );
    await EquipmentService.addUnits(
      catalog.equipmentId,
      {
        count: entry.units,
        serials: Array.from(
          { length: entry.units },
          (_, i) => `${catalog.code}-SN-${String(i + 1).padStart(3, '0')}`,
        ),
      },
      actorId,
    );
    eqCreated += 1;
    eqUnits += entry.units;
    console.log(`  ${catalog.code}  ${entry.name} (${entry.units} units)`);
  }

  let apCreated = 0;
  let apSkipped = 0;
  let apPieces = 0;
  console.log('--- APPARATUS (containers and tools) ---');
  for (const entry of APPARATUS) {
    if (await ApparatusModel.exists({ category: entry.category, name: entry.name })) {
      apSkipped += 1;
      console.log(`  skip     [${entry.category}] ${entry.name} (already exists)`);
      continue;
    }
    const catalog = await ApparatusService.create(
      {
        name: entry.name,
        description: entry.description,
        categoryId: resolveCategory(entry),
        initialQuantity: entry.units,
      },
      actorId,
    );
    // Seed stock is already counted; do not leave a fresh demo database with
    // groups stuck in pending verification.
    await ApparatusService.verifyOpening(catalog.apparatusId, { condition: 'GOOD' }, actorId);
    apCreated += 1;
    apPieces += entry.units;
    console.log(`  ${catalog.group.code}  [${entry.category}] ${entry.name} (${entry.units} pieces)`);
  }

  let chCreated = 0;
  let chSkipped = 0;
  console.log('--- CHEMICALS (consumables) ---');
  for (const entry of CHEMICALS) {
    if (await ChemicalModel.exists({ name: entry.name })) {
      chSkipped += 1;
      console.log(`  skip     ${entry.name} (already exists)`);
      continue;
    }
    const chemical = await ChemicalService.create(
      {
        name: entry.name,
        specification: entry.specification,
        form: entry.form,
        packageLabel: entry.packageLabel,
        packageSize: entry.packageSize,
        packageCount: entry.packageCount,
      },
      actorId,
    );
    chCreated += 1;
    console.log(
      `  ${chemical.code}  ${entry.name}${entry.specification ? `, ${entry.specification}` : ''} ` +
      `(${entry.packageCount} x ${entry.packageSize} ${entry.form === 'LIQUID' ? 'mL' : 'g'})`,
    );
  }

  console.log(
    `\nDone: equipment ${eqCreated} created / ${eqSkipped} existing (${eqUnits} units), ` +
    `apparatus ${apCreated} created / ${apSkipped} existing (${apPieces} pieces), ` +
    `chemicals ${chCreated} created / ${chSkipped} existing.`,
  );
  console.log('Equipment serials are seeded as <catalog-code>-SN-### (e.g. EQG-0001-SN-001).');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
