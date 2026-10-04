// Usage: npx ts-node src/scripts/seed-inventory.ts
// Seeds realistic university lab Equipment + apparatus stock.
// Idempotent: skips codes that already exist. Safe to re-run.
import mongoose from 'mongoose';
import { env } from '../config/env';
import { UserModel } from '../models/User';
import { EquipmentService } from '../services/EquipmentService';
import { EquipmentRepository } from '../repositories/EquipmentRepository';

type SeedItem =
  | { code: string; name: string; description: string; category: string; trackingType: 'INDIVIDUAL'; units: number; serialPrefix: string };

const SEED: SeedItem[] = [
  // ---- Biology: microscopes & culture equipment (individually tracked) ----
  { code: 'MIC-001', name: 'Compound Microscope 40-1000x', description: 'Binocular compound microscope with mechanical stage', category: 'Biology', trackingType: 'INDIVIDUAL', units: 5, serialPrefix: 'MIC-SN' },
  { code: 'STMIC-001', name: 'Stereo Dissecting Microscope 20-40x', description: 'Binocular stereo microscope for dissection work', category: 'Biology', trackingType: 'INDIVIDUAL', units: 4, serialPrefix: 'STM-SN' },
  { code: 'CENT-001', name: 'Microcentrifuge 12,000 rpm', description: 'High-speed microcentrifuge for sample tubes', category: 'Biology', trackingType: 'INDIVIDUAL', units: 2, serialPrefix: 'CENT-SN' },
  { code: 'AUTO-001', name: 'Benchtop Autoclave 18L', description: 'Steam sterilizer for media and instruments', category: 'Biology', trackingType: 'INDIVIDUAL', units: 1, serialPrefix: 'AUTO-SN' },
  { code: 'INC-001', name: 'Laboratory Incubator 53L', description: 'Constant-temperature incubator for cultures', category: 'Biology', trackingType: 'INDIVIDUAL', units: 2, serialPrefix: 'INC-SN' },
  { code: 'VORT-001', name: 'Vortex Mixer 3000 rpm', description: 'Variable-speed test tube vortex mixer', category: 'Biology', trackingType: 'INDIVIDUAL', units: 3, serialPrefix: 'VORT-SN' },
  { code: 'PIP-001', name: 'Adjustable Micropipette 100-1000uL', description: 'Single-channel autoclavable micropipette', category: 'Biology', trackingType: 'INDIVIDUAL', units: 6, serialPrefix: 'PIP-SN' },
  { code: 'SKEL-001', name: 'Human Skeleton Model 85cm', description: 'Half-size anatomical skeleton on stand', category: 'Biology', trackingType: 'INDIVIDUAL', units: 2, serialPrefix: 'SKEL-SN' },
  // ---- Chemistry: bench instruments ----
  { code: 'PHM-001', name: 'Digital pH Meter', description: 'Portable pH meter with calibration buffers', category: 'Chemistry', trackingType: 'INDIVIDUAL', units: 6, serialPrefix: 'PHM-SN' },
  { code: 'SPECT-001', name: 'UV-Vis Spectrophotometer', description: 'Single-beam spectrophotometer with cuvettes', category: 'Chemistry', trackingType: 'INDIVIDUAL', units: 2, serialPrefix: 'SPEC-SN' },
  { code: 'HOT-001', name: 'Hot Plate with Magnetic Stirrer', description: 'Ceramic hot plate with magnetic stirrer', category: 'Chemistry', trackingType: 'INDIVIDUAL', units: 5, serialPrefix: 'HOT-SN' },
  { code: 'BAL-001', name: 'Digital Analytical Balance 0.001g', description: 'Top-loading balance with draft shield', category: 'Chemistry', trackingType: 'INDIVIDUAL', units: 3, serialPrefix: 'BAL-SN' },
  { code: 'WTRB-001', name: 'Thermostatic Water Bath 6L', description: 'Digital water bath for heating samples', category: 'Chemistry', trackingType: 'INDIVIDUAL', units: 3, serialPrefix: 'WTB-SN' },
  { code: 'BUNS-001', name: 'Bunsen Burner with Gas Tubing', description: 'Brass barrel burner with rubber tubing', category: 'Chemistry', trackingType: 'INDIVIDUAL', units: 8, serialPrefix: 'BUNS-SN' },
  // ---- Physics: mechanics, optics & measurement ----
  { code: 'LENS-001', name: 'Concave/Convex Lens Set (6 pcs)', description: 'Glass optics lens set in storage case', category: 'Physics', trackingType: 'INDIVIDUAL', units: 6, serialPrefix: 'LENS-SN' },
  { code: 'PRISM-001', name: 'Equilateral Glass Prism 38mm', description: 'Optical crown-glass prism for refraction labs', category: 'Physics', trackingType: 'INDIVIDUAL', units: 6, serialPrefix: 'PRISM-SN' },
  { code: 'MAG-001', name: 'Bar Magnet Set (N/S pair)', description: 'Alnico bar magnet pair with keepers', category: 'Physics', trackingType: 'INDIVIDUAL', units: 10, serialPrefix: 'MAG-SN' },
  { code: 'SPR-001', name: 'Spring Scale 5N/500g', description: 'Tubular spring balance for force labs', category: 'Physics', trackingType: 'INDIVIDUAL', units: 8, serialPrefix: 'SPR-SN' },
  { code: 'STOP-001', name: 'Digital Stopwatch 1/100s', description: 'Handheld stopwatch for timing experiments', category: 'Physics', trackingType: 'INDIVIDUAL', units: 10, serialPrefix: 'STOP-SN' },
  { code: 'TUNE-001', name: 'Tuning Fork Set 256/384/512 Hz', description: 'Steel tuning forks for sound labs', category: 'Physics', trackingType: 'INDIVIDUAL', units: 4, serialPrefix: 'TUNE-SN' },
  // ---- Earth Science ----
  { code: 'ROCK-001', name: 'Rock & Mineral Study Set (15 specimens)', description: 'Labeled igneous, sedimentary and metamorphic set', category: 'Earth Science', trackingType: 'INDIVIDUAL', units: 5, serialPrefix: 'ROCK-SN' },
  { code: 'BARO-001', name: 'Aneroid Barometer', description: 'Wall-mount barometer for weather labs', category: 'Earth Science', trackingType: 'INDIVIDUAL', units: 2, serialPrefix: 'BARO-SN' },
];

async function main() {
  await mongoose.connect(env.LOCAL_MONGODB_URI);
  const admin = await UserModel.findOne({ role: 'ADMIN' });
  const actorId = admin?.publicId ?? 'seed-script';
  let createdEq = 0;
  let createdUnits = 0;
  let skipped = 0;

  for (const item of SEED) {
    const exists = await EquipmentRepository.findByCode(item.code);
    if (exists) {
      skipped++;
      console.log(`SKIP ${item.code} already exists`);
      continue;
    }
    const eq: any = await EquipmentService.create(
      { code: item.code, name: item.name, description: item.description, category: item.category, trackingType: 'INDIVIDUAL' },
      actorId,
    );
    console.log(`OK ${item.code} INDIVIDUAL x${item.units}`);
    createdEq++;
    for (let i = 1; i <= item.units; i++) {
      const serial = `${item.serialPrefix}-${String(i).padStart(3, '0')}`;
      const unit: any = await EquipmentService.addUnit(eq.equipmentId, { serialNumber: serial, condition: 'GOOD' }, actorId);
      console.log(`  - ${unit.qrCode} ${serial}`);
      createdUnits++;
    }
  }

  console.log(`\nDone: equipment created=${createdEq}, units created=${createdUnits}, skipped=${skipped}`);
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
