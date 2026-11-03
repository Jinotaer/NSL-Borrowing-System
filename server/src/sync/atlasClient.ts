import { EJSON, type Document } from 'bson';
import { MongoClient, type CollationOptions, type Filter } from 'mongodb';
import type { PullResult, PushResult, WireDocument } from './types';

// Direct Atlas transport. The desktop talks to the same database the cloud
// gateway would have written to, so a fresh install can pull every collection
// back. This is only used when the developer sets ATLAS_MONGODB_URI; the
// gateway/device-token mode stays available for deployments that want it.
export class AtlasSyncClient {
  private readonly client: MongoClient;
  private readonly dbName: string;
  private connected = false;

  constructor(uri: string, timeoutMs: number) {
    const budget = Math.max(1000, timeoutMs);
    this.dbName = databaseNameFromUri(uri) || 'lab-borrowing-system';
    this.client = new MongoClient(uri, {
      serverSelectionTimeoutMS: budget,
      connectTimeoutMS: budget,
      appName: 'LabTrack desktop',
    });
  }

  async health(): Promise<boolean> {
    try {
      await this.connect();
      await this.db().command({ ping: 1 });
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    if (!this.connected) return;
    await this.client.close().catch(() => undefined);
    this.connected = false;
  }

  async push(collection: string, docs: WireDocument[]): Promise<PushResult> {
    if (docs.length === 0) return { accepted: [], stale: [] };
    await this.connect();
    const operations = docs.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id } as Document,
        update: lwwPipeline(doc),
        upsert: true,
      },
    }));
    await this.db().collection(collection).bulkWrite(operations, { ordered: false });
    // The local row is only cleared when its syncUpdatedAt is unchanged; the
    // next pull applies whichever side won.
    return { accepted: docs.map((doc) => doc._id), stale: [] };
  }

  // Used by the pre-push identity guard to find a row that already owns a
  // business key. Projection keeps password hashes and large embedded arrays
  // out of the process when they are not needed.
  async find(
    collection: string,
    filter: Filter<Document>,
    options: { collation?: CollationOptions; projection?: Document } = {},
  ): Promise<Document[]> {
    await this.connect();
    return this.db().collection(collection).find(filter, options).toArray();
  }

  async pull(collection: string, cursor: string | null, limit: number): Promise<PullResult> {
    await this.connect();
    const after = decodeCursor(cursor);
    const query = (after
      ? {
          $or: [
            { serverUpdatedAt: { $gt: after.serverUpdatedAt } },
            { serverUpdatedAt: after.serverUpdatedAt, _id: { $gt: after._id } },
          ],
        }
      : { serverUpdatedAt: { $exists: true } }) as Document;

    const rows = await this.db()
      .collection(collection)
      .find(query)
      .sort({ serverUpdatedAt: 1, _id: 1 })
      .limit(limit + 1)
      .toArray();

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1] as (Document & { serverUpdatedAt?: Date }) | undefined;
    const nextCursor =
      last && last.serverUpdatedAt instanceof Date
        ? encodeCursor({ serverUpdatedAt: last.serverUpdatedAt, _id: String(last._id) })
        : cursor;

    return { docs: page as unknown as WireDocument[], nextCursor, hasMore };
  }

  private db() {
    return this.client.db(this.dbName);
  }

  private async connect(): Promise<void> {
    if (this.connected) return;
    await this.client.connect();
    this.connected = true;
  }
}

// Atlas' "Connect your application" string often has no database name, and the
// driver would silently use `test`. Fall back to the app's database instead.
function databaseNameFromUri(uri: string): string {
  const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//i, '');
  const slash = withoutScheme.indexOf('/');
  if (slash === -1) return '';
  const path = withoutScheme.slice(slash + 1).split('?')[0];
  try {
    return decodeURIComponent(path.split('/')[0] || '');
  } catch {
    return '';
  }
}

// Same pipeline as cloud-sync/src/payload.ts: `$literal` keeps domain values
// safe, and `$$NOW` stamps the Atlas server clock rather than the device clock.
function lwwPipeline(doc: WireDocument): Document[] {
  return [
    { $set: { __sync_incoming: { $literal: doc } } },
    {
      $replaceWith: {
        $cond: [
          {
            $or: [
              { $eq: [{ $type: '$updatedAt' }, 'missing'] },
              { $lte: ['$updatedAt', doc.updatedAt] },
            ],
          },
          { $mergeObjects: ['$__sync_incoming', { serverUpdatedAt: '$$NOW' }] },
          '$$ROOT',
        ],
      },
    },
    { $unset: '__sync_incoming' },
  ];
}

function decodeCursor(value: string | null): { serverUpdatedAt: Date; _id: string } | null {
  if (!value) return null;
  try {
    const raw = EJSON.parse(Buffer.from(value, 'base64url').toString('utf8'), { relaxed: false }) as {
      serverUpdatedAt?: unknown;
      _id?: unknown;
    };
    if (!(raw.serverUpdatedAt instanceof Date) || typeof raw._id !== 'string') return null;
    return { serverUpdatedAt: raw.serverUpdatedAt, _id: raw._id };
  } catch {
    // A cursor from an older mode is not usable here; a full pull is safe.
    return null;
  }
}

function encodeCursor(cursor: { serverUpdatedAt: Date; _id: string }): string {
  return Buffer.from(EJSON.stringify(cursor, { relaxed: false }), 'utf8').toString('base64url');
}
