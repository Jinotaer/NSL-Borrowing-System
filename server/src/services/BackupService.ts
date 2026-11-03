import mongoose from 'mongoose';
import JSZip from 'jszip';
import { EJSON } from 'bson';
import { ALL_COLLECTIONS } from '../sync/collections';
import { AppError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { logger } from '../utils/logger';
import {
  BACKUP_FILE_PREFIX,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_MANIFEST_FILE,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_UNCOMPRESSED_BYTES,
  backupCollectionFile,
} from '../config/backup';

type LocalDocument = Record<string, unknown>;
type Snapshot = Map<string, LocalDocument[]>;

export interface BackupFile {
  filename: string;
  buffer: Buffer;
  counts: Record<string, number>;
}

export interface RestoreResult {
  restored: Record<string, number>;
  total: number;
}

interface BackupManifest {
  format?: unknown;
  formatVersion?: unknown;
  counts?: Record<string, unknown>;
}

// Read every operational collection in one snapshot so a backup taken while
// staff are borrowing cannot capture half of a write. Standalone MongoDB (which
// the app warns about but can still boot with) has no transactions, so fall
// back to independent reads rather than blocking a backup entirely.
async function readSnapshot(): Promise<Snapshot> {
  const db = localDb();
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(
      async () => {
        const rows: Snapshot = new Map();
        for (const entry of ALL_COLLECTIONS) {
          rows.set(
            entry.name,
            (await db.collection(entry.name).find({}, { session }).toArray()) as LocalDocument[],
          );
        }
        return rows;
      },
      { readConcern: { level: 'snapshot' } },
    );
  } catch (error) {
    if (!isTransactionsUnsupported(error)) throw error;
    const rows: Snapshot = new Map();
    for (const entry of ALL_COLLECTIONS) {
      rows.set(entry.name, (await db.collection(entry.name).find({}).toArray()) as LocalDocument[]);
    }
    return rows;
  } finally {
    await session.endSession();
  }
}

export const BackupService = {
  async create(): Promise<BackupFile> {
    const db = localDb();
    const snapshot = await readSnapshot();
    const zip = new JSZip();
    const counts: Record<string, number> = {};

    for (const entry of ALL_COLLECTIONS) {
      const docs = snapshot.get(entry.name) ?? [];
      counts[entry.name] = docs.length;
      zip.file(backupCollectionFile(entry.name), EJSON.stringify(docs, { relaxed: false }));
    }

    zip.file(
      BACKUP_MANIFEST_FILE,
      JSON.stringify(
        {
          format: BACKUP_FORMAT,
          formatVersion: BACKUP_FORMAT_VERSION,
          createdAt: new Date().toISOString(),
          database: db.databaseName,
          counts,
        },
        null,
        2,
      ),
    );

    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');

    return {
      filename: `${BACKUP_FILE_PREFIX}-${stamp}.zip`,
      buffer,
      counts,
    };
  },

  async restore(base64: string): Promise<RestoreResult> {
    const buffer = decodeBackup(base64);
    const zip = await loadZip(buffer);
    const manifest = await readManifest(zip);
    const payloads = await readPayloads(zip, manifest);

    requireUsableAdmin(payloads.get('users') ?? []);
    await writeSnapshot(payloads);

    const restored = Object.fromEntries(
      ALL_COLLECTIONS.map((entry) => [entry.name, payloads.get(entry.name)?.length ?? 0]),
    );
    const total = Object.values(restored).reduce((sum, count) => sum + count, 0);
    return { restored, total };
  },
};

function localDb() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError(ErrorCodes.DATABASE_ERROR, 'The local database is not connected.', 503);
  }
  return db;
}

function invalid(message: string) {
  return new AppError(ErrorCodes.BACKUP_INVALID, message, 400);
}

function decodeBackup(base64: string): Buffer {
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0) throw invalid('The selected backup file is empty.');
  if (buffer.length > MAX_BACKUP_BYTES) {
    throw new AppError(
      ErrorCodes.BACKUP_TOO_LARGE,
      'The selected backup file is larger than 50 MB.',
      413,
    );
  }
  // A ZIP always starts with "PK". Checking here gives a clean message before
  // JSZip tries to parse an arbitrary file.
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw invalid('That file is not a LabTrack backup ZIP.');
  }
  return buffer;
}

async function loadZip(buffer: Buffer): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(buffer);
  } catch {
    throw invalid('The backup ZIP is damaged and could not be opened.');
  }
}

async function readManifest(zip: JSZip): Promise<BackupManifest> {
  const entry = zip.file(BACKUP_MANIFEST_FILE);
  if (!entry) throw invalid('The backup is missing its manifest.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(await entry.async('string'));
  } catch {
    throw invalid('The backup manifest is not valid JSON.');
  }

  const manifest = parsed as BackupManifest;
  if (!manifest || typeof manifest !== 'object' || manifest.format !== BACKUP_FORMAT) {
    throw invalid('That file is not a LabTrack backup.');
  }
  if (manifest.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new AppError(
      ErrorCodes.BACKUP_UNSUPPORTED,
      'That backup was made by a different version of LabTrack.',
      400,
    );
  }
  if (!manifest.counts || typeof manifest.counts !== 'object' || Array.isArray(manifest.counts)) {
    throw invalid('The backup manifest is missing its record counts.');
  }
  return manifest;
}

async function readPayloads(zip: JSZip, manifest: BackupManifest): Promise<Snapshot> {
  const payloads: Snapshot = new Map();
  let declaredTotal = 0;

  for (const entry of ALL_COLLECTIONS) {
    const file = zip.file(backupCollectionFile(entry.name));
    if (!file) throw invalid(`The backup is missing the ${entry.name} data.`);

    const declared = declaredUncompressedSize(file);
    if (declared !== null) {
      declaredTotal += declared;
      if (declaredTotal > MAX_BACKUP_UNCOMPRESSED_BYTES) {
        throw new AppError(
          ErrorCodes.BACKUP_TOO_LARGE,
          'The backup expands to more data than this system can restore.',
          413,
        );
      }
    }
  }

  let actualTotal = 0;
  for (const entry of ALL_COLLECTIONS) {
    const file = zip.file(backupCollectionFile(entry.name))!;
    let parsed: unknown;
    try {
      const text = await file.async('string');
      actualTotal += Buffer.byteLength(text);
      if (actualTotal > MAX_BACKUP_UNCOMPRESSED_BYTES) {
        throw new AppError(
          ErrorCodes.BACKUP_TOO_LARGE,
          'The backup expands to more data than this system can restore.',
          413,
        );
      }
      parsed = EJSON.parse(text, { relaxed: false });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw invalid(`The ${entry.name} data in this backup is unreadable.`);
    }

    if (!Array.isArray(parsed)) {
      throw invalid(`The ${entry.name} data in this backup is not a list of records.`);
    }
    for (const doc of parsed) {
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        throw invalid(`The ${entry.name} data in this backup contains an invalid record.`);
      }
    }

    const expected = Number(manifest.counts?.[entry.name]);
    if (!Number.isInteger(expected) || expected !== parsed.length) {
      throw invalid(`The ${entry.name} data does not match the backup manifest.`);
    }
    payloads.set(entry.name, parsed as LocalDocument[]);
  }

  return payloads;
}

function requireUsableAdmin(users: LocalDocument[]): void {
  const usable = users.some(
    (user) =>
      user.role === 'ADMIN' &&
      user.active !== false &&
      user.deleted !== true &&
      user.approvalPending !== true &&
      typeof user.passwordHash === 'string' &&
      user.passwordHash.length > 0,
  );
  if (!usable) {
    throw new AppError(
      ErrorCodes.BACKUP_UNUSABLE,
      'This backup has no usable administrator account. Restoring it would lock you out.',
      400,
    );
  }
}

async function writeSnapshot(payloads: Snapshot): Promise<void> {
  const db = localDb();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(
      async () => {
        for (const entry of ALL_COLLECTIONS) {
          const docs = payloads.get(entry.name) ?? [];
          const collection = db.collection(entry.name);
          await collection.deleteMany({}, { session });
          if (docs.length > 0) {
            await collection.insertMany(docs, { session, ordered: true });
          }
        }
      },
      { writeConcern: { w: 'majority' } },
    );
  } catch (error) {
    logger.error({ err: error }, 'Local backup restore failed');
    if (isTransactionsUnsupported(error)) {
      throw new AppError(
        ErrorCodes.BACKUP_RESTORE_FAILED,
        'Restoring requires the local MongoDB replica set. Start mongod with --replSet rs0 and try again.',
        503,
      );
    }
    throw new AppError(
      ErrorCodes.BACKUP_RESTORE_FAILED,
      'The backup could not be restored. Your existing data was not changed.',
      500,
    );
  } finally {
    await session.endSession();
  }
}

function declaredUncompressedSize(file: JSZip.JSZipObject): number | null {
  const data = (file as unknown as { _data?: { uncompressedSize?: unknown } })._data;
  return typeof data?.uncompressedSize === 'number' ? data.uncompressedSize : null;
}

function isTransactionsUnsupported(error: unknown): boolean {
  const value = error as { code?: unknown; message?: unknown };
  const message = typeof value?.message === 'string' ? value.message : '';
  return (
    value?.code === 20 ||
    /transaction numbers are only allowed|does not support transactions|replica set member or mongos/i.test(
      message,
    )
  );
}
