import mongoose from 'mongoose';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCategoryCode, nextCode, isValidCategoryPrefix } from '../utils/ids';
import { Condition } from '../types/domain';
import { AuditService } from './AuditService';
import { OTHER_CATEGORY_SENTINEL } from '../models/ApparatusCategory';
import { ApparatusCategoryService } from './ApparatusCategoryService';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { emptyQuantities } from '../models/apparatusGroup';

const MAX_UNITS_PER_ADD = 500;

export interface CreateApparatusInput {
  name: string;
  categoryId: string;
  /** Typed name when categoryId is the OTHER sentinel. Resolved or created. */
  otherCategory?: string;
  /** Optional two-letter barcode prefix for a newly created custom category. */
  otherCategoryPrefix?: string;
  unitLabel?: string;
  supplier?: string;
  dateIn?: string;
  description?: string;
  /** Opening physical count. It stays pending until staff verify the count. */
  initialQuantity?: number;
  /** Opening condition; DAMAGED/MISSING stock is recorded in that bucket. */
  condition?: Condition;
  /** Single-use stock: consumed, never borrowed or returned. */
  disposable?: boolean;
}

export interface AddApparatusUnitsInput {
  count: number;
  condition?: Condition;
}

function assertQuantity(value: unknown, label = 'Quantity'): number {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_UNITS_PER_ADD) {
    throw new AppError(
      ErrorCodes.INVALID_QUANTITY,
      `${label} must be a whole number from 1 to ${MAX_UNITS_PER_ADD}.`,
      400,
    );
  }
  return quantity;
}

// Opening counts come from a full physical inventory, so they are not capped
// like a restock. The stored value is still a safe integer.
function assertOpeningQuantity(value: unknown): number {
  const quantity = Number(value);
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new AppError(
      ErrorCodes.INVALID_QUANTITY,
      'Opening quantity must be a whole number of at least 1.',
      400,
    );
  }
  return quantity;
}

function stockBucket(
  verifiedAt: Date | undefined,
  condition: Condition | undefined,
): 'available' | 'damaged' | 'missing' | 'pending' {
  // Before the one-time opening count, every piece waits so verification can
  // classify the whole group with one condition. Afterwards the added stock is
  // lendable immediately unless it arrived damaged or missing.
  if (!verifiedAt) return 'pending';
  if (condition === 'DAMAGED') return 'damaged';
  if (condition === 'MISSING') return 'missing';
  return 'available';
}

/**
 * APPARATUS catalogs only: containers and tools (beakers, test tubes, flasks).
 * Each catalog owns exactly ONE group with ONE barcode. Registering or
 * restocking adds a COUNT to that same group; it never mints another barcode.
 */
export const ApparatusService = {
  async create(input: CreateApparatusInput, actorId: string) {
    const initialQuantity = assertOpeningQuantity(input.initialQuantity ?? 1);

    // Resolve before opening the transaction: an unknown category is a client
    // error, not something to roll back. The OTHER sentinel turns the typed name
    // into a real row, so the vocabulary stays made of ids and never of text.
    const category =
      input.categoryId === OTHER_CATEGORY_SENTINEL
        ? await ApparatusCategoryService.resolveOrCreate(
            input.otherCategory ?? '',
            actorId,
            input.otherCategoryPrefix,
          )
        : await ApparatusCategoryService.resolve(input.categoryId);
    if (!category.codePrefix || !isValidCategoryPrefix(category.codePrefix)) {
      throw new AppError(
        ErrorCodes.APPARATUS_CATEGORY_INVALID,
        'This apparatus category has no valid barcode prefix.',
        400,
      );
    }

    const apparatusId = newId();
    const groupId = newId();
    const session = await mongoose.startSession();
    try {
      let created: any;
      await session.withTransaction(async () => {
        const code = await nextCode('APPG', session);
        const groupCode = await nextCategoryCode(category.codePrefix, session);
        const quantities = emptyQuantities();
        quantities.pending = initialQuantity;
        const now = new Date();
        created = await ApparatusRepository.create(
          {
            apparatusId,
            code,
            categoryId: category.categoryId,
            category: category.name,
            trackingMethod: 'QUANTITY',
            name: input.name,
            unitLabel: input.unitLabel?.trim() || 'pieces',
            supplier: input.supplier?.trim() || undefined,
            dateIn: input.dateIn?.trim() || undefined,
            description: input.description,
            disposable: Boolean(input.disposable),
            group: {
              groupId,
              code: groupCode,
              quantities,
              semesterSnapshots: [],
              createdAt: now,
              updatedAt: now,
            },
          },
          session,
        );
        await InventoryMovementModel.create(
          [{
            movementId: newId(),
            itemKind: 'APPARATUS',
            itemId: apparatusId,
            unitId: groupId,
            type: 'INITIAL_STOCK',
            quantity: initialQuantity,
            quantityDelta: initialQuantity,
            toBucket: 'pending',
            reason: 'Opening count',
            performedBy: actorId,
            timestamp: now,
          }],
          { session },
        );
      });
      await AuditService.record({
        actorId,
        action: 'APPARATUS_CREATE',
        entityType: 'apparatus',
        entityId: apparatusId,
        newValues: {
          ...input,
          code: created.code,
          groupCode: created.group.code,
          initialQuantity,
          category: category.name,
        },
      });
      return created;
    } finally {
      await session.endSession();
    }
  },

  /**
   * Restock the existing group. The barcode is already on the container, so
   * nothing new is minted and the caller prints no new label. Stock added before
   * opening verification joins `pending`; after verification it is available.
   */
  async addUnits(apparatusId: string, input: AddApparatusUnitsInput, actorId: string) {
    const count = assertQuantity(input.count, 'Count');

    const session = await mongoose.startSession();
    try {
      let updated: any;
      await session.withTransaction(async () => {
        const catalog = await ApparatusRepository.findByApparatusId(apparatusId, session);
        if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Apparatus not found');
        const bucket = stockBucket(catalog.group.openingVerifiedAt, input.condition);
        updated = await ApparatusRepository.addGroupStock(
          apparatusId,
          count,
          bucket,
          session,
        );
        if (!updated) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Apparatus not found');
        await InventoryMovementModel.create(
          [{
            movementId: newId(),
            itemKind: 'APPARATUS',
            itemId: apparatusId,
            unitId: catalog.group.groupId,
            type: 'INITIAL_STOCK',
            quantity: count,
            quantityDelta: count,
            toBucket: bucket,
            reason: 'Stock added',
            performedBy: actorId,
            timestamp: new Date(),
          }],
          { session },
        );
      });
      await AuditService.record({
        actorId,
        action: 'APPARATUS_STOCK_ADD',
        entityType: 'apparatus',
        entityId: apparatusId,
        newValues: { count, groupCode: updated?.group?.code, condition: input.condition },
      });
      return updated;
    } finally {
      await session.endSession();
    }
  },

  /**
   * Confirm the physical opening count. The entered quantity is moved from
   * pending into available (or damaged/missing) in one atomic pipeline update.
   */
  async verifyOpening(
    apparatusId: string,
    input: { condition?: Condition },
    actorId: string,
  ) {
    const condition = input.condition ?? 'GOOD';
    const to = condition === 'DAMAGED' ? 'damaged' : condition === 'MISSING' ? 'missing' : 'available';

    const session = await mongoose.startSession();
    try {
      let updated: any;
      await session.withTransaction(async () => {
        const catalog = await ApparatusRepository.findByApparatusId(apparatusId, session);
        if (!catalog) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'Apparatus not found');
        if (catalog.group.openingVerifiedAt) {
          updated = catalog;
          return;
        }
        const pending = catalog.group.quantities?.pending ?? 0;
        updated = await ApparatusRepository.verifyGroupOpening(apparatusId, to, actorId, session);
        if (!updated) {
          updated = await ApparatusRepository.findByApparatusId(apparatusId, session);
          return;
        }
        if (pending > 0) {
          await InventoryMovementModel.create(
            [{
              movementId: newId(),
              itemKind: 'APPARATUS',
              itemId: apparatusId,
              unitId: catalog.group.groupId,
              type: 'ADJUSTMENT',
              quantity: pending,
              quantityDelta: 0,
              fromBucket: 'pending',
              toBucket: to,
              reason: 'Opening count verified',
              performedBy: actorId,
              timestamp: new Date(),
            }],
            { session },
          );
        }
      });
      await AuditService.record({
        actorId,
        action: 'APPARATUS_OPENING_VERIFIED',
        entityType: 'apparatus',
        entityId: apparatusId,
        newValues: { condition, groupCode: updated?.group?.code },
      });
      return updated;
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
