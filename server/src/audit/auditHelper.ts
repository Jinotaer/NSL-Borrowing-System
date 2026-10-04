import { AuditService } from '../services/AuditService';

// Thin audit façade living in src/audit/ per required folder layout.
export async function audit(
  actorId: string, action: string, entityType: string, entityId: string,
  extra: { oldValues?: unknown; newValues?: unknown; metadata?: unknown; workstation?: string } = {},
) {
  return AuditService.record({ actorId, action, entityType, entityId, ...extra });
}
