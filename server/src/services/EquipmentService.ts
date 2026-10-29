import mongoose from 'mongoose';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { AppError, ConflictError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCode, nextCodes } from '../utils/ids';
import { isDuplicateKeyError, normalizeEquipmentSerial } from '../utils/registryRules';
import { Condition } from '../types/domain';
import { AuditService } from './AuditService';
import { ApparatusCategoryService } from './ApparatusCategoryService';

// Registering a catalog is cheap and routine; the batch cap only exists so one
// mis-typed number cannot start a 10,000-element transaction.
const MAX_UNITS_PER_ADD = 500;

export interface CreateEquipmentInput {
  name: string;
  categoryId?: string;
  otherCategory?: string;
  otherCategoryPrefix?: string;
  supplier?: string;
  dateIn?: string;
  description?: string;
  notes?: string;
  /** First physical item, created atomically with the catalog. Serial is optional. */
  initialUnit?: { serialNumber?: string; condition?: Condition };
}

export interface AddUnitsInput {
  count: number;
  serials?: (string | undefined)[];
  condition?: Condition;
  notes?: string;
}

// EQUIPMENT catalogs only: instruments and machines (microscope, centrifuge,
// micropipette, analytical balance). Peer registry — see ApparatusService.
//
// The API supports two steps: `create` registers the catalog and, when
// `initialUnit` is supplied, its first physical item; `addUnits` mints more
// (each with its own EQ-#### code and barcode) as stock arrives. The Register
// Equipment form always sends `initialUnit`, so registration stays one step.
export const EquipmentService = {
  async create(input: CreateEquipmentInput, actorId: string) {
    let category: { categoryId: string; name: string } | null = null;
    if (input.categoryId) {
      category = input.categoryId === 'OTHER' && input.otherCategory
        ? await ApparatusCategoryService.resolveOrCreate(
            input.otherCategory,
            actorId,
            input.otherCategoryPrefix,
          )
        : await ApparatusCategoryService.resolve(input.categoryId);
    }

    const initialSerial = input.initialUnit
      ? normalizeEquipmentSerial(input.initialUnit.serialNumber)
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
          if (input.initialUnit) {
            const [unitCode] = await nextCodes('EQ', 1, session);
            units = [
              {
                unitId: newId(),
                code: unitCode,
                ...(initialSerial ? { serialNumber: initialSerial } : {}),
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
              categoryId: category?.categoryId,
              category: category?.name,
              supplier: input.supplier?.trim() || undefined,
              dateIn: input.dateIn?.trim() || undefined,
              description: input.description,
              notes: input.notes,
              units,
              active: true,
            },
            session,
          );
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

    // Serials stay optional. Blank entries become undefined so several
    // serial-less items can coexist; any supplied serial must be unique both
    // within the batch and against the rest of the registry.
    const serials = Array.from({ length: count }, (_, i) =>
      normalizeEquipmentSerial(input.serials?.[i]),
    );
    const providedSerials = serials.filter((s): s is string => Boolean(s));
    const seen = new Set<string>();
    for (const serial of providedSerials) {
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
          const conflict = await EquipmentRepository.findSerialConflict(providedSerials, session);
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
            ...(serials[i] ? { serialNumber: serials[i] } : {}),
            status: 'AVAILABLE',
            condition: input.condition || 'GOOD',
            notes: input.notes,
            createdAt: now,
          }));
          const updated = await EquipmentRepository.pushUnits(equipmentId, units, session);
          if (!updated) {
            throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Equipment not found');
          }
        });
      } catch (e) {
        if (isDuplicateKeyError(e) && providedSerials.length > 0) {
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
          serials: units.map((u) => u.serialNumber).filter(Boolean),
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
    return archived;
  },
};
