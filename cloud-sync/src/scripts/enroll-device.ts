import { randomUUID } from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { config } from '../config';
import { closeDatabase, connectDatabase } from '../db';

// Usage:
//   npm run enroll -- --device-id LAB-DESKTOP-01 --name "Front desk"
//   npm run enroll -- --device-id LAB-DESKTOP-01 --name "Front desk" --backup
//   npm run enroll -- --revoke --device-id LAB-DESKTOP-01
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const deviceId = valueOf(args, '--device-id') || process.env.SYNC_DEVICE_ID || 'LAB-DESKTOP-01';
  const name = valueOf(args, '--name') || process.env.SYNC_DEVICE_NAME || 'LabTrack desktop';
  const revoke = args.includes('--revoke');
  const backup = args.includes('--backup');

  const db = await connectDatabase();

  if (revoke) {
    const result = await db
      .collection('sync_devices')
      .updateOne({ _id: deviceId as never }, { $set: { active: false, revokedAt: new Date() } });
    if (result.matchedCount === 0) {
      // eslint-disable-next-line no-console
      console.error(`No device named ${deviceId}`);
      process.exitCode = 1;
    } else {
      // eslint-disable-next-line no-console
      console.log(`Device ${deviceId} revoked.`);
    }
    await closeDatabase();
    return;
  }

  const token = jwt.sign(
    { scope: backup ? ['sync', 'backup'] : 'sync', name },
    config.SYNC_JWT_SECRET,
    {
      subject: deviceId,
      jwtid: randomUUID(),
      expiresIn: config.SYNC_TOKEN_TTL as SignOptions['expiresIn'],
      algorithm: 'HS256',
    },
  );

  await db.collection('sync_devices').updateOne(
    { _id: deviceId as never },
    {
      $set: {
        name,
        active: true,
        lastEnrolledAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );

  await closeDatabase();

  // The token is a credential. Print it once and store it in the desktop app's
  // safeStorage-backed settings, never in a repository or a screenshot.
  // eslint-disable-next-line no-console
  console.log(`\nDevice ${deviceId} enrolled.\n\nSYNC_DEVICE_TOKEN=${token}\n`);
}

function valueOf(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  return args[index + 1];
}

main().catch(async (error) => {
  // eslint-disable-next-line no-console
  console.error('Device enrollment failed', error);
  await closeDatabase().catch(() => {});
  process.exit(1);
});
