import mongoose from 'mongoose';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';
import { ConflictError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, generateUnitQr } from '../utils/ids';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AuditService } from './AuditService';

export const EquipmentService = {
  async create(input: { code: string; name: string; description?: string; category: string; trackingType: 'INDIVIDUAL' }, actorId: string) {
    const dup = await EquipmentRepository.findByCode(input.code);
    if (dup) throw new ConflictError(ErrorCodes.CONFLICT, `Equipment code ${input.code} already exists`);
    const equipmentId = newId();
    const session = await mongoose.startSession();
    try {
      let created: any;
      await session.withTransaction(async () => {
        created = await EquipmentModel_create({ equipmentId, code: input.code.toUpperCase(), name: input.name, description: input.description, category: input.category, trackingType: 'INDIVIDUAL', totalQuantity: 0, active: true }, session);
        await SyncQueueRepository.enqueue({ operationId: newId(), entityType: 'equipment', entityId: equipmentId, operation: 'CREATE', payload: created.toObject(), status: 'PENDING', attempts: 0 });
      });
      await AuditService.record({ actorId, action: 'EQUIPMENT_CREATE', entityType: 'equipment', entityId: equipmentId, newValues: input });
      return created;
    } finally {
      await session.endSession();
    }
  },

  async addUnit(equipmentId: string, input: { serialNumber?: string; condition?: any; notes?: string }, actorId: string) {
    const eq = await EquipmentRepository.findByEquipmentId(equipmentId);
    if (!eq || !eq.active) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found or archived');
    if (eq.trackingType !== 'INDIVIDUAL') throw new ValidationError('Only INDIVIDUAL equipment has units');
    // Retry loop guarantees QR uniqueness even under concurrency.
    for (let attempt = 0; attempt < 5; attempt++) {
      const qrCode = generateUnitQr();
      try {
        const unit: any = await EquipmentUnitRepository.create({ unitId: newId(), equipmentId, qrCode, serialNumber: input.serialNumber, condition: input.condition || 'GOOD', status: 'AVAILABLE', notes: input.notes });
        await AuditService.record({ actorId, action: 'QR_GENERATE', entityType: 'equipmentUnit', entityId: unit.unitId, newValues: { qrCode } });
        await SyncQueueRepository.enqueue({ operationId: newId(), entityType: 'equipmentUnit', entityId: unit.unitId, operation: 'CREATE', payload: unit.toObject(), status: 'PENDING', attempts: 0 });
        return unit;
      } catch (e: any) {
        if (e?.code === 11000) continue; // QR collision → regenerate
        throw e;
      }
    }
    throw new ConflictError(ErrorCodes.DUPLICATE_QR, 'Could not generate unique QR, retry');
  },

  async archive(equipmentId: string, actorId: string) {
    const eq = await EquipmentRepository.findByEquipmentId(equipmentId);
    if (!eq) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found');
    const archived = await EquipmentRepository.archive(equipmentId);
    await AuditService.record({ actorId, action: 'EQUIPMENT_ARCHIVE', entityType: 'equipment', entityId: equipmentId, oldValues: { active: true }, newValues: { active: false } });
    await SyncQueueRepository.enqueue({ operationId: newId(), entityType: 'equipment', entityId: equipmentId, operation: 'ARCHIVE', payload: { equipmentId }, status: 'PENDING', attempts: 0 });
    return archived;
  },
};

import { EquipmentModel } from '../models/Equipment';
async function EquipmentModel_create(data: any, session: any) {
  const docs = await EquipmentModel.create([data], { session });
  return docs[0];
}
