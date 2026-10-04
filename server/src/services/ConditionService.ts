import { ConditionLogModel } from '../models/ConditionLog';
import { newId } from '../utils/ids';
import { Condition } from '../types/domain';

// Manual condition recording outside of borrow/return (e.g. staff spots damage on shelf).
export const ConditionService = {
  async record(input: { equipmentId: string; unitId?: string; previousCondition?: Condition; newCondition: Condition; notes?: string }, recordedBy: string) {
    const log = await ConditionLogModel.create({
      logId: newId(), equipmentId: input.equipmentId, unitId: input.unitId,
      previousCondition: input.previousCondition, newCondition: input.newCondition,
      notes: input.notes, recordedBy, timestamp: new Date(),
    });
    const { AuditService } = await import('./AuditService');
    await AuditService.record({ actorId: recordedBy, action: 'CONDITION_RECORD', entityType: 'equipmentUnit', entityId: input.unitId || input.equipmentId, newValues: input });
    return log;
  },
  history(equipmentId: string, unitId?: string, limit = 50) {
    return ConditionLogModel.find({ ...(unitId ? { unitId } : { equipmentId }) }).sort({ timestamp: -1 }).limit(limit).exec();
  },
};
