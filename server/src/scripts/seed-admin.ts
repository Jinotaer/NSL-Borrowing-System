// Usage: npm run seed:admin -- --id EMP-0001 --email admin@labtrack.local --password <secret> --name "Lab Admin"
// Creates the first ADMIN user. Re-running backfills the email on the existing admin.
import mongoose from 'mongoose';
import { env } from '../config/env';
import { UserModel, normalizeIdNumber } from '../models/User';
import { hashPassword } from '../auth/password';
import { newId } from '../utils/ids';

async function main() {
  const args = Object.fromEntries(
    process.argv.slice(2).reduce<string[][]>((acc, a, i, arr) => {
      if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
      return acc;
    }, []),
  );
  const idNumber = normalizeIdNumber(args.id || process.env.SEED_ID || 'admin');
  const email = (args.email || process.env.SEED_EMAIL || 'admin@labtrack.local').toLowerCase().trim();
  const password = args.password || process.env.SEED_PASSWORD || '';
  const fullName = args.name || 'Laboratory Administrator';
  await mongoose.connect(env.LOCAL_MONGODB_URI);
  const existing = await UserModel.findOne({ role: 'ADMIN' });
  if (existing) {
    let updated = false;
    if (email && existing.email !== email) {
      const clash = await UserModel.findOne({ email });
      if (clash && clash.publicId !== existing.publicId) {
        console.error(`Email ${email} is already used by another account.`);
        process.exit(1);
      }
      existing.email = email;
      updated = true;
    }
    if (password && password.length >= 8) {
      existing.passwordHash = await hashPassword(password);
      updated = true;
      console.log(`Admin password updated.`);
    }
    if (idNumber && existing.idNumber !== idNumber) {
      existing.idNumber = idNumber;
      updated = true;
    }
    if (updated) {
      await existing.save();
      console.log(`Admin updated: ${existing.email} (${existing.publicId})`);
    } else {
      console.log(`Admin already exists: ${existing.email} (${existing.publicId})`);
    }
    await mongoose.disconnect();
    return;
  }
  if (!password || password.length < 8) {
    console.error('Provide --password <8+ chars> (or SEED_PASSWORD env)');
    process.exit(1);
  }
  const user = await UserModel.create({
    publicId: newId(), fullName, idNumber, email,
    passwordHash: await hashPassword(password), role: 'ADMIN', active: true,
  });
  console.log(`Admin created: ${user.email} (${user.publicId})`);
  await mongoose.disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
