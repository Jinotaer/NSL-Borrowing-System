import mongoose from 'mongoose';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { AppError, ConflictError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { ItemKind, isValidCategoryPrefix, newId, nextCategoryCode, nextCode } from '../utils/ids';
import { isDuplicateKeyError, normalizeEquipmentSerial, requireCatalogName } from '../utils/registryRules';
import { AuditService } from './AuditService';
import { ApparatusCategoryService } from './ApparatusCategoryService';
import { OTHER_CATEGORY_SENTINEL } from '../models/ApparatusCategory';
import {
  emptyQuantities,
  groupStatus,
  QUANTITY_BUCKETS,
  totalQuantity,
  QuantityBucket,
} from '../models/apparatusGroup';
import { InventoryMovementModel } from '../models/InventoryMovement';

export interface UpdateRegistryItemInput {
  name: string;
  targetKind: ItemKind;
  serialNumber?: string;
  categoryId?: string;
  otherCategory?: string;
  otherCategoryPrefix?: string;
  supplier?: string;
  dateIn?: string;
  unitLabel?: string;
  disposable?: boolean;
}

export interface RegistryItemResult {
  moved: boolean;
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  code: string;
  catalogCode: string;
  name: string;
  serialNumber?: string;
  quantity?: number;
}

function loadSource(itemKind: ItemKind, itemId: string, session?: mongoose.ClientSession) {
  return itemKind === 'EQUIPMENT'
    ? EquipmentRepository.findByEquipmentId(itemId, session)
    : ApparatusRepository.findByApparatusId(itemId, session);
}

function sourceNotFound(itemKind: ItemKind) {
  return new NotFoundError(
    ErrorCodes.EQUIPMENT_NOT_FOUND,
    itemKind === 'EQUIPMENT' ? 'Equipment not found' : 'Apparatus not found',
  );
}

function unitNotFound() {
  return new NotFoundError(ErrorCodes.EQUIPMENT_UNIT_NOT_FOUND, 'Item not found');
}

function sourceItem(sourceKind: ItemKind, source: any, unitId: string) {
  if (sourceKind === 'EQUIPMENT') {
    return (source.units ?? []).find((u: any) => u.unitId === unitId);
  }
  if (source.group?.groupId !== unitId) return undefined;
  const group = source.group;
  return {
    unitId: group.groupId,
    code: group.code,
    status: groupStatus(group.quantities, source.disposable),
    condition: group.quantities?.damaged > 0 ? 'DAMAGED' : 'GOOD',
    createdAt: group.createdAt,
    quantities: group.quantities,
  };
}

function assertMovable(sourceKind: ItemKind, source: any, unit: any) {
  if (sourceKind === 'EQUIPMENT') {
    if (unit.status === 'BORROWED') {
      throw new ConflictError(
        ErrorCodes.CONFLICT,
        'Return this item before moving it to another registry.',
      );
    }
    if (!source.active) {
      throw new ConflictError(
        ErrorCodes.CONFLICT,
        'Archived equipment cannot be moved to another registry.',
      );
    }
    return;
  }

  const quantities = source.group?.quantities ?? {};
  if ((quantities.borrowed ?? 0) > 0) {
    throw new ConflictError(
      ErrorCodes.CONFLICT,
      'Return every borrowed piece from this group before moving it to another registry.',
    );
  }
  // `totalQuantity` excludes missing pieces because they are not on hand, but a
  // move must account for every bucket: a group with one available and one
  // missing beaker is not a one-piece group that can be collapsed.
  const everyPiece = QUANTITY_BUCKETS.reduce(
    (sum, bucket) => sum + Number(quantities[bucket] ?? 0),
    0,
  );
  if (
    everyPiece !== 1 ||
    (quantities.available ?? 0) !== 1 ||
    !source.group?.openingVerifiedAt
  ) {
    throw new ConflictError(
      ErrorCodes.CONFLICT,
      'Only a verified group with exactly one available piece can move to Equipment. Edit the group in place instead.',
    );
  }
}

function equipmentStatusBucket(status: string): QuantityBucket {
  if (status === 'AVAILABLE') return 'available';
  if (status === 'MAINTENANCE') return 'maintenance';
  if (status === 'DAMAGED') return 'damaged';
  if (status === 'LOST') return 'missing';
  if (status === 'RETIRED') return 'retired';
  throw new ConflictError(ErrorCodes.CONFLICT, 'Borrowed equipment cannot move to Apparatus.');
}

/**
 * Resolve the category for an apparatus target. Reusing the current category is
 * allowed even if it has since been retired; choosing a different one requires
 * a live row, exactly like registration.
 */
async function resolveTargetCategory(
  input: UpdateRegistryItemInput,
  source: any,
  sourceKind: ItemKind,
  actorId: string,
) {
  if (sourceKind === 'APPARATUS' && source.categoryId) {
    if (!input.categoryId || input.categoryId === source.categoryId) {
      const category = await ApparatusCategoryService.getForCatalog(source.categoryId);
      return {
        categoryId: category.categoryId,
        name: category.name,
        codePrefix: category.codePrefix,
      };
    }
  }
  if (!input.categoryId) {
    throw new AppError(
      ErrorCodes.APPARATUS_CATEGORY_INVALID,
      'Choose a category for this apparatus item.',
      400,
    );
  }
  if (input.categoryId === OTHER_CATEGORY_SENTINEL) {
    const category = await ApparatusCategoryService.resolveOrCreate(
      input.otherCategory ?? '',
      actorId,
      input.otherCategoryPrefix,
    );
    return {
      categoryId: category.categoryId,
      name: category.name,
      codePrefix: category.codePrefix,
    };
  }
  const category = await ApparatusCategoryService.resolve(input.categoryId);
  return {
    categoryId: category.categoryId,
    name: category.name,
    codePrefix: category.codePrefix,
  };
}

/**
 * Edit one item/group, optionally moving it between the peer registries.
 *
 * Equipment is a serialized item. Apparatus is one quantity group: editing it in
 * place keeps its group barcode even when the category changes. A move across
 * registries mints destination codes because the prefix encodes the registry;
 * apparatus therefore only moves out when it has one verified, available piece.
 */
export const RegistryItemService = {
  async updateUnit(
    sourceKind: ItemKind,
    itemId: string,
    unitId: string,
    input: UpdateRegistryItemInput,
    actorId: string,
  ): Promise<RegistryItemResult> {
    const name = requireCatalogName(input.name);
    const targetKind = input.targetKind;
    const moved = sourceKind !== targetKind;
    const serial = targetKind === 'EQUIPMENT'
      ? normalizeEquipmentSerial(input.serialNumber)
      : undefined;

    // Read once before opening the transaction so a missing item is a clean 404
    // and a category can be resolved without nesting a second transaction inside
    // the move. The transaction re-reads everything it writes.
    const source = await loadSource(sourceKind, itemId);
    if (!source) throw sourceNotFound(sourceKind);
    const unit = sourceItem(sourceKind, source, unitId);
    if (!unit) throw unitNotFound();
    if (moved) assertMovable(sourceKind, source, unit);

    const category = targetKind === 'APPARATUS'
      ? await resolveTargetCategory(input, source, sourceKind, actorId)
      : null;

    const equipmentCategory = targetKind === 'EQUIPMENT' && input.categoryId
      ? (input.categoryId === 'OTHER' && input.otherCategory
          ? await ApparatusCategoryService.resolveOrCreate(input.otherCategory, actorId, input.otherCategoryPrefix)
          : await ApparatusCategoryService.resolve(input.categoryId))
      : null;

    const session = await mongoose.startSession();
    try {
      let result: RegistryItemResult | undefined;
      try {
        await session.withTransaction(async () => {
          const current = await loadSource(sourceKind, itemId, session);
          if (!current) throw sourceNotFound(sourceKind);
          const currentUnit = sourceItem(sourceKind, current, unitId);
          if (!currentUnit) throw unitNotFound();
          if (moved) assertMovable(sourceKind, current, currentUnit);

          // Same-registry equipment edit.
          if (!moved && sourceKind === 'EQUIPMENT') {
            if (serial && serial !== currentUnit.serialNumber) {
              const conflict = await EquipmentRepository.findSerialConflict([serial], session);
              if (conflict) {
                throw new ConflictError(
                  ErrorCodes.CONFLICT,
                  `Serial number ${serial} is already registered on ${conflict.code}`,
                );
              }
            }

            const updated = await EquipmentRepository.updateUnit(
              itemId,
              unitId,
              {
                name,
                serialNumber: serial,
                ...(equipmentCategory ? { categoryId: equipmentCategory.categoryId, category: equipmentCategory.name } : {}),
                ...(input.supplier !== undefined ? { supplier: input.supplier.trim() || undefined } : {}),
                ...(input.dateIn !== undefined ? { dateIn: input.dateIn.trim() || undefined } : {}),
              },
              session,
            );
            const updatedUnit = updated?.units.find((u: any) => u.unitId === unitId);
            if (!updated || !updatedUnit) throw unitNotFound();

            result = {
              moved: false,
              itemKind: 'EQUIPMENT',
              itemId,
              unitId,
              code: updatedUnit.code,
              catalogCode: updated.code,
              name,
              serialNumber: updatedUnit.serialNumber,
            };
            return;
          }

          // Same-registry apparatus edit. The barcode belongs to the group, so a
          // category rename never rewrites an existing label.
          if (!moved) {
            const updated = await ApparatusRepository.updateCatalog(
              itemId,
              {
                name,
                categoryId: category!.categoryId,
                category: category!.name,
                ...(input.unitLabel !== undefined ? { unitLabel: input.unitLabel.trim() || 'pieces' } : {}),
                ...(input.supplier !== undefined ? { supplier: input.supplier.trim() || undefined } : {}),
                ...(input.dateIn !== undefined ? { dateIn: input.dateIn.trim() || undefined } : {}),
                ...(input.disposable !== undefined ? { disposable: input.disposable } : {}),
              },
              session,
            );
            if (!updated?.group) throw unitNotFound();

            result = {
              moved: false,
              itemKind: 'APPARATUS',
              itemId,
              unitId,
              code: updated.group.code,
              catalogCode: updated.code,
              name,
              quantity: totalQuantity(updated.group.quantities),
            };
            return;
          }

          // Apparatus group -> one serialized equipment item.
          if (targetKind === 'EQUIPMENT') {
            if (serial) {
              const conflict = await EquipmentRepository.findSerialConflict([serial], session);
              if (conflict) {
                throw new ConflictError(
                  ErrorCodes.CONFLICT,
                  `Serial number ${serial} is already registered on ${conflict.code}`,
                );
              }
            }

            const newEquipmentId = newId();
            const newUnitId = newId();
            const catalogCode = await nextCode('EQG', session);
            const unitCode = await nextCode('EQ', session);
            const created = await EquipmentRepository.create(
              {
                equipmentId: newEquipmentId,
                code: catalogCode,
                name,
                description: current.description,
                units: [
                  {
                    unitId: newUnitId,
                    code: unitCode,
                    ...(serial ? { serialNumber: serial } : {}),
                    status: 'AVAILABLE',
                    condition: currentUnit.condition,
                    createdAt: currentUnit.createdAt ?? new Date(),
                  },
                ],
                active: true,
              },
              session,
            );

            const sourceAfter = await ApparatusRepository.clearGroup(itemId, unitId, session);
            if (!sourceAfter?.group || totalQuantity(sourceAfter.group.quantities) !== 0) {
              throw unitNotFound();
            }
            await InventoryMovementModel.create(
              [{
                movementId: newId(),
                itemKind: 'APPARATUS',
                itemId,
                unitId,
                type: 'ADJUSTMENT',
                quantity: 1,
                quantityDelta: -1,
                fromBucket: 'available',
                reason: 'Moved to Equipment registry',
                performedBy: actorId,
                timestamp: new Date(),
              }],
              { session },
            );

            result = {
              moved: true,
              itemKind: 'EQUIPMENT',
              itemId: newEquipmentId,
              unitId: newUnitId,
              code: unitCode,
              catalogCode,
              name,
              serialNumber: serial,
              quantity: 1,
            };
            return;
          }

          // Equipment unit -> one-piece apparatus group.
          const newApparatusId = newId();
          const newGroupId = newId();
          if (!category!.codePrefix || !isValidCategoryPrefix(category!.codePrefix)) {
            throw new AppError(
              ErrorCodes.APPARATUS_CATEGORY_INVALID,
              'The destination category has no valid barcode prefix.',
              400,
            );
          }
          const catalogCode = await nextCode('APPG', session);
          const groupCode = await nextCategoryCode(category!.codePrefix, session);
          const quantities = emptyQuantities();
          quantities[equipmentStatusBucket(currentUnit.status)] = 1;
          const now = new Date();
          await ApparatusRepository.create(
            {
              apparatusId: newApparatusId,
              code: catalogCode,
              categoryId: category!.categoryId,
              category: category!.name,
              trackingMethod: 'QUANTITY',
              name,
              description: current.description,
              disposable: Boolean(input.disposable),
              group: {
                groupId: newGroupId,
                code: groupCode,
                quantities,
                openingVerifiedAt: now,
                openingVerifiedBy: actorId,
                semesterSnapshots: [],
                createdAt: currentUnit.createdAt ?? now,
                updatedAt: now,
              },
            },
            session,
          );
          await InventoryMovementModel.create(
            [{
              movementId: newId(),
              itemKind: 'APPARATUS',
              itemId: newApparatusId,
              unitId: newGroupId,
              type: 'INITIAL_STOCK',
              quantity: 1,
              quantityDelta: 1,
              toBucket: equipmentStatusBucket(currentUnit.status),
              reason: 'Moved from Equipment registry',
              performedBy: actorId,
              timestamp: now,
            }],
            { session },
          );

          const sourceAfter = await EquipmentRepository.pullUnit(itemId, unitId, session);
          if (!sourceAfter || sourceAfter.units.some((u: any) => u.unitId === unitId)) {
            throw unitNotFound();
          }
          if (sourceAfter.units.length === 0 && sourceAfter.active) {
            await EquipmentRepository.archive(itemId, session);
          }

          result = {
            moved: true,
            itemKind: 'APPARATUS',
            itemId: newApparatusId,
            unitId: newGroupId,
            code: groupCode,
            catalogCode,
            name,
            quantity: 1,
          };
        });
      } catch (e) {
        if (isDuplicateKeyError(e) && targetKind === 'EQUIPMENT' && serial) {
          throw new ConflictError(ErrorCodes.CONFLICT, `Serial number ${serial} already exists`);
        }
        throw e;
      }

      if (!result) throw new Error('Registry item update produced no result.');

      await AuditService.record({
        actorId,
        action: result.moved ? 'REGISTRY_ITEM_MOVED' : 'REGISTRY_ITEM_UPDATED',
        entityType: result.moved ? 'inventoryItem' : sourceKind.toLowerCase(),
        entityId: result.moved ? result.itemId : itemId,
        oldValues: {
          itemKind: sourceKind,
          itemId,
          unitId,
          unitCode: unit.code,
          catalogCode: source.code,
          name: source.name,
          serialNumber: unit.serialNumber ?? null,
          categoryId: sourceKind === 'APPARATUS' ? (source as any).categoryId : null,
          quantity: sourceKind === 'APPARATUS'
            ? totalQuantity((source as any).group?.quantities)
            : 1,
        },
        newValues: {
          ...result,
          categoryId: category?.categoryId ?? null,
        },
      });

      return result;
    } finally {
      await session.endSession();
    }
  },
};
