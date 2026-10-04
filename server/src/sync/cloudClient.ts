import { env } from '../config/env';

// HTTP push to the cloud ingest endpoint. operationId is sent as
// x-idempotency-key; cloud must persist it and answer 409 ALREADY_PROCESSED
// on retry instead of inserting a duplicate.
export async function pushOperation(op: { operationId: string; entityType: string; entityId: string; operation: string; payload: unknown }): Promise<{ duplicate: boolean }> {
  if (!env.CLOUD_API_URL) throw new Error('CLOUD_API_URL not configured');
  const res = await fetch(`${env.CLOUD_API_URL}/sync/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.CLOUD_API_KEY, 'x-idempotency-key': op.operationId },
    body: JSON.stringify({ entityType: op.entityType, entityId: op.entityId, operation: op.operation, payload: op.payload }),
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 409) return { duplicate: true };
  if (!res.ok) throw new Error(`Cloud ingest failed: HTTP ${res.status}`);
  return { duplicate: false };
}

// Conflict policy: lab-local borrowing facts win for operational entities
// (a borrow happened physically); cloud validation failures park the op as
// CONFLICT for admin review instead of silently dropping it.
export function classifyCloudError(message: string): 'RETRY' | 'CONFLICT' {
  if (/validation|schema|invalid/i.test(message)) return 'CONFLICT';
  return 'RETRY';
}
