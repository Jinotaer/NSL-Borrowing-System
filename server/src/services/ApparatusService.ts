import mongoose from 'mongoose';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCode, nextCodes } from '../utils/ids';
import { Condition, TrackingType } from '../types/domain';
import { AuditService } from './AuditService';
import { OTHER_CATEGORY_SENTINEL } from '../models/ApparatusCategory';
import { ApparatusCategoryService } from './ApparatusCategoryService';

// Registering a catalog is cheap and routine; the batch cap only exists so one
// mis-typed number cannot start a 10,000-element transaction.
const MAX_UNITS_PER_ADD = 500;

export interface CreateApparatusInput {
  name: string;
  categoryId: string;
  /** Typed name when categoryId is the OTHER sentinel. Resolved or created. */
  otherCategory?: string;
  description?: string;
  notes?: string;
}

export interface AddApparatusUnitsInput {
  count: number;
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

// APPARATUS catalogs only: containers and tools (beaker, test tube, flask,
// graduated cylinder). Peer registry — see EquipmentService.
//
// Same two-step shape as equipment: `create` registers the NAME once, `addUnits`
// mints the physical items (each with its own APP-#### code and barcode).
// There is no `active`/archive flag here: apparatus is retired per unit via
// status, not archived.
export const ApparatusService = {
  async create(input: CreateApparatusInput, actorId: string) {
    // Resolve before opening the transaction: an unknown category is a client
    // error, not something to roll back. The OTHER sentinel turns the typed name
    // into a real row, so the vocabulary stays made of ids and never of text.
    const category =
      input.categoryId === OTHER_CATEGORY_SENTINEL
        ? await ApparatusCategoryService.resolveOrCreate(input.otherCategory ?? '', actorId)
        : await ApparatusCategoryService.resolve(input.categoryId);
    // Apparatus has no manufacturer serial and is always tracked per physical
    // item. QUANTITY was never implemented; any value on the raw body is ignored
    // so the stored contract cannot drift.
    const trackingMethod: TrackingType = 'INDIVIDUAL';

    const apparatusId = newId();
    const session = await mongoose.startSession();
    try {
      let created: any;
      await session.withTransaction(async () => {
        const code = await nextCode('APPG', session);
        created = await ApparatusRepository.create(
          {
            apparatusId,
            code,
            categoryId: category.categoryId,
            category: category.name,
            trackingMethod,
            name: input.name,
            description: input.description,
            notes: input.notes,
            units: [],
          },
          session,
        );
        await enqueue('apparatus', apparatusId, 'CREATE', created.toObject(), session);
      });
      await AuditService.record({
        actorId,
        action: 'APPARATUS_CREATE',
        entityType: 'apparatus',
        entityId: apparatusId,
        newValues: { ...input, code: created.code, category: category.name },
      });
      return created;
    } finally {
      await session.endSession();
    }
  },

  async addUnits(apparatusId: string, input: AddApparatusUnitsInput, actorId: string) {
    const count = Number(input.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_UNITS_PER_ADD) {
      throw new AppError(ErrorCodes.INVALID_QUANTITY, `Count must be 1-${MAX_UNITS_PER_ADD}.`, 400);
    }

    const catalog = await ApparatusRepository.findByApparatusId(apparatusId);
    if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Apparatus not found');

    const session = await mongoose.startSession();
    try {
      let units: any[] = [];
      await session.withTransaction(async () => {
        const codes = await nextCodes('APP', count, session);
        const now = new Date();
        units = codes.map((code) => ({
          unitId: newId(),
          code,
          status: 'AVAILABLE',
          condition: input.condition || 'GOOD',
          notes: input.notes,
          createdAt: now,
        }));
        const updated = await ApparatusRepository.pushUnits(apparatusId, units, session);
        if (!updated) {
          throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Apparatus not found');
        }
        await enqueue('apparatus', apparatusId, 'ADD_UNITS', units, session);
      });
      await AuditService.record({
        actorId,
        action: 'APPARATUS_UNITS_ADD',
        entityType: 'apparatus',
        entityId: apparatusId,
        newValues: { count, codes: units.map((u) => u.code) },
      });
      return units;
    } finally {
      await session.endSession();
    }
  },

  async getById(apparatusId: string) {
    const ap = await ApparatusRepository.findByApparatusId(apparatusId);
    if (!ap) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Apparatus not found');
    return ap;
  },

};
