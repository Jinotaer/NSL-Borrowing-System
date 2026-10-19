import mongoose from 'mongoose';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { AppError, ConflictError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { ItemKind, newId, nextCode } from '../utils/ids';
import { isDuplicateKeyError, requireCatalogName, requireEquipmentSerial } from '../utils/registryRules';
import { AuditService } from './AuditService';
import { ApparatusCategoryService } from './ApparatusCategoryService';
import { OTHER_CATEGORY_SENTINEL } from '../models/ApparatusCategory';

export interface UpdateRegistryItemInput {
  name: string;
  targetKind: ItemKind;
  serialNumber?: string;
  categoryId?: string;
  otherCategory?: string;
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
}

async function enqueue(
  entityType: string,
  entityId: string,
  operation: string,
  payload: unknown,
  session?: mongoose.ClientSession,
) {
  await SyncQueueRepository.enqueue(
    {
      operationId: newId(),
      entityType,
      entityId,
      operation,
      payload: payload as Record<string, unknown>,
      status: 'PENDING',
      attempts: 0,
    },
    session,
  );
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

function assertMovable(sourceKind: ItemKind, source: any, unit: any) {
  if (unit.status === 'BORROWED') {
    throw new ConflictError(
      ErrorCodes.CONFLICT,
      'Return this item before moving it to another registry.',
    );
  }
  if (sourceKind === 'EQUIPMENT' && !source.active) {
    throw new ConflictError(
      ErrorCodes.CONFLICT,
      'Archived equipment cannot be moved to another registry.',
    );
  }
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
      return { categoryId: source.categoryId, name: source.category };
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
    );
    return { categoryId: category.categoryId, name: category.name };
  }
  const category = await ApparatusCategoryService.resolve(input.categoryId);
  return { categoryId: category.categoryId, name: category.name };
}

/**
 * Edit one physical item, optionally moving it between the peer registries.
 *
 * A move mints a new catalog and unit code because the prefix is the registry:
 * EQ-#### cannot live in Apparatus and APP-#### cannot live in Equipment. The
 * source unit is removed in the same transaction, and an equipment catalog left
 * with no units is archived rather than deleted so its history stays readable.
 * Borrowed items are refused because their active transaction still points at
 * the old itemKind/itemId pair.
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
      ? requireEquipmentSerial(input.serialNumber)
      : undefined;

    // Read once before opening the transaction so a missing item is a clean 404
    // and a category can be resolved without nesting a second transaction inside
    // the move. The transaction re-reads everything it writes.
    const source = await loadSource(sourceKind, itemId);
    if (!source) throw sourceNotFound(sourceKind);
    const unit = source.units.find((u: any) => u.unitId === unitId);
    if (!unit) throw unitNotFound();
    if (moved) assertMovable(sourceKind, source, unit);

    const category = targetKind === 'APPARATUS'
      ? await resolveTargetCategory(input, source, sourceKind, actorId)
      : null;

    const session = await mongoose.startSession();
    try {
      let result: RegistryItemResult | undefined;
      try {
        await session.withTransaction(async () => {
          const current = await loadSource(sourceKind, itemId, session);
          if (!current) throw sourceNotFound(sourceKind);
          const currentUnit = current.units.find((u: any) => u.unitId === unitId);
          if (!currentUnit) throw unitNotFound();
          if (moved) assertMovable(sourceKind, current, currentUnit);

          if (!moved && sourceKind === 'EQUIPMENT') {
            if (serial !== currentUnit.serialNumber) {
              const conflict = await EquipmentRepository.findSerialConflict([serial!], session);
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
              { name, serialNumber: serial! },
              session,
            );
            const updatedUnit = updated?.units.find((u: any) => u.unitId === unitId);
            if (!updated || !updatedUnit) throw unitNotFound();

            await enqueue(
              'equipment',
              itemId,
              'UPDATE',
              {
                equipmentId: itemId,
                unitId,
                unitCode: updatedUnit.code,
                name,
                serialNumber: serial,
              },
              session,
            );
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

          if (!moved) {
            const updated = await ApparatusRepository.updateCatalog(
              itemId,
              {
                name,
                categoryId: category!.categoryId,
                category: category!.name,
              },
              session,
            );
            const updatedUnit = updated?.units.find((u: any) => u.unitId === unitId);
            if (!updated || !updatedUnit) throw unitNotFound();

            await enqueue(
              'apparatus',
              itemId,
              'UPDATE',
              {
                apparatusId: itemId,
                unitId,
                unitCode: updatedUnit.code,
                name,
                categoryId: category!.categoryId,
              },
              session,
            );
            result = {
              moved: false,
              itemKind: 'APPARATUS',
              itemId,
              unitId,
              code: updatedUnit.code,
              catalogCode: updated.code,
              name,
            };
            return;
          }

          if (targetKind === 'EQUIPMENT') {
            const conflict = await EquipmentRepository.findSerialConflict([serial!], session);
            if (conflict) {
              throw new ConflictError(
                ErrorCodes.CONFLICT,
                `Serial number ${serial} is already registered on ${conflict.code}`,
              );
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
                notes: current.notes,
                units: [
                  {
                    unitId: newUnitId,
                    code: unitCode,
                    serialNumber: serial,
                    status: currentUnit.status,
                    condition: currentUnit.condition,
                    notes: currentUnit.notes,
                    createdAt: currentUnit.createdAt ?? new Date(),
                  },
                ],
                active: true,
              },
              session,
            );

            const sourceAfter = await ApparatusRepository.pullUnit(itemId, unitId, session);
            if (!sourceAfter || sourceAfter.units.some((u: any) => u.unitId === unitId)) {
              throw unitNotFound();
            }

            await enqueue('equipment', newEquipmentId, 'CREATE', created.toObject(), session);
            await enqueue(
              'apparatus',
              itemId,
              'UPDATE',
              {
                apparatusId: itemId,
                unitId,
                removed: true,
                movedTo: 'EQUIPMENT',
                newEquipmentId,
              },
              session,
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
            };
            return;
          }

          const newApparatusId = newId();
          const newUnitId = newId();
          const catalogCode = await nextCode('APPG', session);
          const unitCode = await nextCode('APP', session);
          const created = await ApparatusRepository.create(
            {
              apparatusId: newApparatusId,
              code: catalogCode,
              categoryId: category!.categoryId,
              category: category!.name,
              trackingMethod: 'INDIVIDUAL',
              name,
              description: current.description,
              notes: current.notes,
              units: [
                {
                  unitId: newUnitId,
                  code: unitCode,
                  status: currentUnit.status,
                  condition: currentUnit.condition,
                  notes: currentUnit.notes,
                  createdAt: currentUnit.createdAt ?? new Date(),
                },
              ],
            },
            session,
          );

          const sourceAfter = await EquipmentRepository.pullUnit(itemId, unitId, session);
          if (!sourceAfter || sourceAfter.units.some((u: any) => u.unitId === unitId)) {
            throw unitNotFound();
          }
          const archivedSource = sourceAfter.units.length === 0 && sourceAfter.active;
          if (archivedSource) {
            await EquipmentRepository.archive(itemId, session);
          }

          await enqueue('apparatus', newApparatusId, 'CREATE', created.toObject(), session);
          await enqueue(
            'equipment',
            itemId,
            'UPDATE',
            {
              equipmentId: itemId,
              unitId,
              removed: true,
              movedTo: 'APPARATUS',
              newApparatusId,
              archived: archivedSource,
            },
            session,
          );
          result = {
            moved: true,
            itemKind: 'APPARATUS',
            itemId: newApparatusId,
            unitId: newUnitId,
            code: unitCode,
            catalogCode,
            name,
          };
        });
      } catch (e) {
        if (isDuplicateKeyError(e) && targetKind === 'EQUIPMENT') {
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
