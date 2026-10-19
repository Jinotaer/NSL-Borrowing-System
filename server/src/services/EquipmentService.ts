import mongoose from 'mongoose';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AppError, ConflictError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCode, nextCodes } from '../utils/ids';
import { isDuplicateKeyError, requireEquipmentSerial } from '../utils/registryRules';
import { Condition } from '../types/domain';
import { AuditService } from './AuditService';

// Registering a catalog is cheap and routine; the batch cap only exists so one
// mis-typed number cannot start a 10,000-element transaction.
const MAX_UNITS_PER_ADD = 500;

export interface CreateEquipmentInput {
  name: string;
  description?: string;
  notes?: string;
  /** First physical item, created atomically with the catalog. */
  initialUnit?: { serialNumber: string; condition?: Condition };
}

export interface AddUnitsInput {
  count: number;
  serials?: (string | undefined)[];
  condition?: Condition;
  notes?: string;
}

async function enqueue(entityType: string, entityId: string, operation: string, payload: unknown, session?: mongoose.ClientSession) {
  await SyncQueueRepository.enqueue({
    operationId: newId(),
    entityType,
    entityId,
    operation,
    payload: payload as Record<string, unknown>,
    status: 'PENDING',
    attempts: 0,
  }, session);
}

// EQUIPMENT catalogs only: instruments and machines (microscope, centrifuge,
// micropipette, analytical balance). Peer registry — see ApparatusService.
//
// Two steps by design. `create` registers the NAME once; `addUnits` mints the
// physical items (each with its own EQ-#### code and barcode) as stock arrives.
export const EquipmentService = {
  async create(input: CreateEquipmentInput, actorId: string) {
    const initialSerial = input.initialUnit
      ? requireEquipmentSerial(input.initialUnit.serialNumber)
      : undefined;
    const equipmentId = newId();
    const session = await mongoose.startSession();
    try {
      let created: any;
      try {
        await session.withTransaction(async () => {
          if (initialSerial) {
            const conflict = await EquipmentRepository.findSerialConflict([initialSerial], session);
            if (conflict) {
              throw new ConflictError(
                ErrorCodes.CONFLICT,
                `Serial number ${initialSerial} is already registered on ${conflict.code}`,
              );
            }
          }

          const code = await nextCode('EQG', session);
          let units: any[] = [];
          if (initialSerial) {
            const [unitCode] = await nextCodes('EQ', 1, session);
            units = [
              {
                unitId: newId(),
                code: unitCode,
                serialNumber: initialSerial,
                status: 'AVAILABLE',
                condition: input.initialUnit?.condition ?? 'GOOD',
                createdAt: new Date(),
              },
            ];
          }

          created = await EquipmentRepository.create(
            {
              equipmentId,
              code,
              name: input.name,
              description: input.description,
              notes: input.notes,
              units,
              active: true,
            },
            session,
          );
          await enqueue('equipment', equipmentId, 'CREATE', created.toObject(), session);
        });
      } catch (e) {
        if (isDuplicateKeyError(e) && initialSerial) {
          throw new ConflictError(ErrorCodes.CONFLICT, `Serial number ${initialSerial} already exists`);
        }
        throw e;
      }
      await AuditService.record({
        actorId,
        action: 'EQUIPMENT_CREATE',
        entityType: 'equipment',
        entityId: equipmentId,
        newValues: {
          ...input,
          code: created.code,
          ...(created.units?.[0] ? { unitCode: created.units[0].code } : {}),
        },
      });
      return created;
    } finally {
      await session.endSession();
    }
  },

  /**
   * Append N physical items to an existing catalog. Returns the newly minted
   * units only — the caller needs their codes to hand back a label sheet.
   * A rollback also unwinds the code counter, so a failed batch burns no codes.
   * Every minted item is immediately available to borrow.
   */
  async addUnits(equipmentId: string, input: AddUnitsInput, actorId: string) {
    const count = Number(input.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_UNITS_PER_ADD) {
      throw new AppError(ErrorCodes.INVALID_QUANTITY, `Count must be 1-${MAX_UNITS_PER_ADD}.`, 400);
    }

    // One serial per physical item, and no serial may appear twice in the batch.
    const serials = Array.from({ length: count }, (_, i) =>
      requireEquipmentSerial(input.serials?.[i]),
    );
    const seen = new Set<string>();
    for (const serial of serials) {
      if (seen.has(serial)) {
        throw new AppError(
          ErrorCodes.VALIDATION_ERROR,
          `Serial number ${serial} appears twice in this batch.`,
          400,
        );
      }
      seen.add(serial);
    }

    const catalog = await EquipmentRepository.findByEquipmentId(equipmentId);
    if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found');
    if (!catalog.active) {
      throw new AppError(ErrorCodes.EQUIPMENT_UNAVAILABLE, `${catalog.code} is archived`, 409);
    }

    const session = await mongoose.startSession();
    try {
      let units: any[] = [];
      try {
        await session.withTransaction(async () => {
          const conflict = await EquipmentRepository.findSerialConflict(serials, session);
          if (conflict) {
            throw new ConflictError(
              ErrorCodes.CONFLICT,
              `Serial number ${conflict.serialNumber} is already registered on ${conflict.code}`,
            );
          }

          const codes = await nextCodes('EQ', count, session);
          const now = new Date();
          units = codes.map((code, i) => ({
            unitId: newId(),
            code,
            serialNumber: serials[i],
            status: 'AVAILABLE',
            condition: input.condition || 'GOOD',
            notes: input.notes,
            createdAt: now,
          }));
          const updated = await EquipmentRepository.pushUnits(equipmentId, units, session);
          if (!updated) {
            throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found');
          }
          await enqueue('equipment', equipmentId, 'ADD_UNITS', units, session);
        });
      } catch (e) {
        if (isDuplicateKeyError(e)) {
          throw new ConflictError(ErrorCodes.CONFLICT, 'One of those serial numbers already exists');
        }
        throw e;
      }
      await AuditService.record({
        actorId,
        action: 'EQUIPMENT_UNITS_ADD',
        entityType: 'equipment',
        entityId: equipmentId,
        newValues: {
          count,
          codes: units.map((u) => u.code),
          serials: units.map((u) => u.serialNumber),
        },
      });
      return units;
    } finally {
      await session.endSession();
    }
  },

  async getById(equipmentId: string) {
    const eq = await EquipmentRepository.findByEquipmentId(equipmentId);
    if (!eq) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found');
    return eq;
  },

  async archive(equipmentId: string, actorId: string) {
    const eq = await EquipmentRepository.findByEquipmentId(equipmentId);
    if (!eq) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found');
    const archived = await EquipmentRepository.archive(equipmentId);
    await AuditService.record({
      actorId,
      action: 'EQUIPMENT_ARCHIVE',
      entityType: 'equipment',
      entityId: equipmentId,
      oldValues: { active: true },
      newValues: { active: false },
    });
    await enqueue('equipment', equipmentId, 'ARCHIVE', { equipmentId });
    return archived;
  },
};
