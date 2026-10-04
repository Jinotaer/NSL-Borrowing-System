import mongoose from 'mongoose';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { SyncLogModel } from '../models/SyncLog';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { newId } from '../utils/ids';
import { AuditService } from './AuditService';

// ---- Cloud client (HTTP push to Atlas-backed API) ----
// Local Mongo stays primary. Each op carries operationId as idempotency key:
// cloud stores processed operationIds and returns success-without-duplicate on retry.
async function pushToCloud(op: any): Promise<{ duplicate: boolean }> {
  if (!env.CLOUD_API_URL) throw new Error('CLOUD_API_URL not configured');
  const res = await fetch(`${env.CLOUD_API_URL}/sync/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.CLOUD_API_KEY, 'x-idempotency-key': op.operationId },
    body: JSON.stringify({ entityType: op.entityType, entityId: op.entityId, operation: op.operation, payload: op.payload }),
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 409) return { duplicate: true }; // already processed
  if (!res.ok) throw new Error(`Cloud rejected op: HTTP ${res.status}`);
  return { duplicate: false };
}

function backoffDelay(attempts: number): number {
  const d = env.SYNC_BASE_DELAY_MS * 2 ** Math.min(attempts, 6);
  return Math.min(d, env.SYNC_MAX_DELAY_MS);
}

export const SyncService = {
  async tick(limit = 20) {
    if (!env.SYNC_ENABLED || !env.CLOUD_API_URL) return { processed: 0, skipped: true };
    const due = await SyncQueueRepository.claimDue(limit);
    let processed = 0;
    for (const op of due) {
      try {
        await SyncQueueRepository.markStatus(op.operationId, { status: 'PROCESSING', lastAttemptAt: new Date(), attempts: op.attempts + 1 });
        const { duplicate } = await pushToCloud(op);
        await SyncQueueRepository.markStatus(op.operationId, { status: 'SYNCED', processedAt: new Date(), lastError: duplicate ? 'duplicate-suppressed' : undefined });
        await SyncLogModel.create({ syncId: newId(), operationId: op.operationId, direction: 'PUSH', result: 'SUCCESS', detail: duplicate ? 'duplicate' : 'synced', timestamp: new Date() });
        processed++;
      } catch (err: any) {
        const attempts = op.attempts + 1;
        const failed = attempts >= env.SYNC_MAX_ATTEMPTS;
        await SyncQueueRepository.markStatus(op.operationId, {
          status: failed ? 'FAILED' : 'PENDING',
          lastError: String(err?.message || err),
          nextRetryAt: new Date(Date.now() + backoffDelay(attempts)),
        });
        await SyncLogModel.create({ syncId: newId(), operationId: op.operationId, direction: 'PUSH', result: failed ? 'FAILED' : 'SKIPPED', detail: String(err?.message || err), timestamp: new Date() });
        logger.warn({ err, operationId: op.operationId }, 'Sync op failed, will retry');
      }
    }
    return { processed };
  },

  async status() {
    const [pending, failed, conflict] = await Promise.all([
      SyncQueueRepository.countByStatus('PENDING'),
      SyncQueueRepository.countByStatus('FAILED'),
      SyncQueueRepository.countByStatus('CONFLICT'),
    ]);
    const last = await SyncLogModel.findOne().sort({ timestamp: -1 }).lean();
    return { pending, failed, conflict, lastSync: last?.timestamp || null, cloudConfigured: !!env.CLOUD_API_URL };
  },

  async retryFailed() {
    const r = await mongoose.connection.collection('syncqueues').updateMany(
      { status: 'FAILED' },
      { $set: { status: 'PENDING', nextRetryAt: new Date(), lastError: undefined } },
    );
    await AuditService.record({ actorId: 'system', action: 'SYNC_RETRY', entityType: 'syncQueue', entityId: 'all-failed', metadata: { matched: r.matchedCount } });
    return { requeued: r.modifiedCount };
  },
};
