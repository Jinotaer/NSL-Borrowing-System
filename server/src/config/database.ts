import mongoose from 'mongoose';
import { env } from './env';
import { logger } from '../utils/logger';

// Local MongoDB is the PRIMARY operational DB. The app must boot and serve
// even when Atlas/internet is down — sync worker handles cloud later.
// It refuses to boot WITHOUT local Mongo, because every borrow/return
// commits there first (offline-first source of truth).
export async function connectLocalMongo(): Promise<void> {
  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(env.LOCAL_MONGODB_URI, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    logger.info({ uri: maskUri(env.LOCAL_MONGODB_URI) }, 'Local MongoDB connected');
  } catch (err) {
    logger.error({ err }, 'Local MongoDB connection failed — refusing to boot without primary DB');
    logger.error(
      'Fix: 1) install MongoDB Community Server  2) start mongod on 127.0.0.1:27017 ' +
        'with --replSet rs0  3) run "npm run init:replset". Full steps: server/docs/LOCAL_MONGO.md',
    );
    throw err;
  }

  mongoose.connection.on('disconnected', () => logger.warn('Local MongoDB disconnected'));
  mongoose.connection.on('error', (e) => logger.error({ err: e }, 'Local MongoDB error'));

  await warnIfStandalone();
}

// Borrowing/returns use multi-document transactions, which MongoDB only allows
// on replica sets — a plain standalone mongod WILL reject them at runtime.
// This probe warns at boot instead of failing mid-transaction in front of staff.
async function warnIfStandalone(): Promise<void> {
  try {
    const db = mongoose.connection.db as unknown as { admin?: () => { command: (c: object) => Promise<any> } } | undefined;
    const hello = await db?.admin?.().command({ hello: 1 });
    if (hello && !hello.setName) {
      logger.warn(
        'Local MongoDB is STANDALONE (no replica set). Borrow/return transactions require ' +
          'a single-node replica set: restart mongod with --replSet rs0, then run "npm run init:replset". ' +
          'See server/docs/LOCAL_MONGO.md',
      );
    }
  } catch {
    // Probe must never block boot.
  }
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}

function maskUri(uri: string): string {
  return uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@');
}
