import { EJSON } from 'bson';
import type { PullResult, PushResult, SyncConfig, WireDocument } from './types';

export class CloudSyncError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(message: string, status = 0, body = '') {
    super(message);
    this.name = 'CloudSyncError';
    this.status = status;
    this.body = body;
  }
}

interface CloudClientOptions extends Pick<SyncConfig, 'url' | 'token' | 'requestTimeoutMs'> {}

// The cloud API is intentionally a narrow, project-specific protocol, not a
// generic Mongo proxy. A device token can only touch the eight synced
// collections, and every document carries its own LWW timestamp.
export class CloudSyncClient {
  private readonly base: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(options: CloudClientOptions) {
    this.base = options.url.replace(/\/+$/, '');
    this.token = options.token;
    this.timeoutMs = Math.max(1000, options.requestTimeoutMs);
  }

  async health(): Promise<boolean> {
    try {
      const response = await fetch(`${this.base}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(Math.min(this.timeoutMs, 5000)),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async push(collection: string, docs: WireDocument[]): Promise<PushResult> {
    return this.pushTo('/api/sync/push', collection, docs);
  }

  async backupPush(collection: string, docs: WireDocument[]): Promise<PushResult> {
    return this.pushTo('/api/backup/push', collection, docs);
  }

  private async pushTo(path: string, collection: string, docs: WireDocument[]): Promise<PushResult> {
    const response = await this.request(path, {
      collection,
      payload: EJSON.stringify(docs),
    });
    const body = response as { accepted?: unknown; stale?: unknown };
    const accepted = Array.isArray(body.accepted) ? body.accepted.filter(isString) : [];
    const stale = Array.isArray(body.stale) ? body.stale.filter(isString) : [];
    return { accepted, stale };
  }

  async pull(collection: string, cursor: string | null, limit: number): Promise<PullResult> {
    const response = (await this.request('/api/sync/pull', {
      collection,
      cursor,
      limit,
    })) as { docs?: unknown; nextCursor?: unknown; hasMore?: unknown };

    if (typeof response.docs !== 'string') {
      throw new CloudSyncError('Cloud pull returned no EJSON payload', 502);
    }

    const parsed = EJSON.parse(response.docs, { relaxed: false });
    if (!Array.isArray(parsed)) {
      throw new CloudSyncError('Cloud pull payload was not an array', 502);
    }

    return {
      docs: parsed as WireDocument[],
      nextCursor: typeof response.nextCursor === 'string' ? response.nextCursor : null,
      hasMore: response.hasMore === true,
    };
  }

  private async request(path: string, body: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.token}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CloudSyncError(`Cloud sync is unreachable: ${message}`, 0);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new CloudSyncError(
        `Cloud sync rejected the request (HTTP ${response.status})`,
        response.status,
        text.slice(0, 500),
      );
    }

    try {
      return text ? JSON.parse(text) : {};
    } catch {
      throw new CloudSyncError('Cloud sync returned invalid JSON', 502, text.slice(0, 500));
    }
  }
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}
