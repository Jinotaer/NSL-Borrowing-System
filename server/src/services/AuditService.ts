import { AuditLogModel } from '../models/AuditLog';
import { newId } from '../utils/ids';
import { logger } from '../utils/logger';

// Append-only audit. No update/delete API is exposed for audit logs.
export const AuditService = {
  async record(input: {
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    oldValues?: unknown;
    newValues?: unknown;
    metadata?: unknown;
    workstation?: string;
  }) {
    try {
      await AuditLogModel.create({ auditId: newId(), timestamp: new Date(), ...input });
    } catch (err) {
      // Audit must never break the main flow — log internally instead.
      logger.error({ err, ...input }, 'Failed to write audit log');
    }
  },
  list(filter: Record<string, unknown> = {}, page = 1, limit = 50) {
    return AuditLogModel.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  },
};
