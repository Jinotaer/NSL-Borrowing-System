// One-time setup: converts the local standalone mongod (started with
// --replSet rs0) into a single-node replica set so multi-document
// transactions (borrowing/returns) work. Safe to re-run.
// Usage: npm run init:replset   (mongod must already be running)
import mongoose from 'mongoose';
import { env } from '../config/env';

async function main() {
  await mongoose.connect(env.LOCAL_MONGODB_URI);
  const admin = (mongoose.connection.db as any).admin();
  try {
    const res = await admin.command({ replSetInitiate: {} });
    console.log('Replica set initiated:', res?.ok === 1 ? 'OK (rs0)' : res);
  } catch (e: any) {
    if (/already initialized/i.test(String(e?.message))) {
      console.log('Replica set already initialized — nothing to do.');
    } else {
      console.error('replSetInitiate failed:', e?.message);
      console.error('Is mongod running with --replSet rs0? See server/docs/LOCAL_MONGO.md');
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
