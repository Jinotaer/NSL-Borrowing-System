import mongoose from 'mongoose';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId } from '../utils/ids';
import { DEFAULT_CATEGORY_NAMES } from '../models/ApparatusCategory';
import { AuditService } from './AuditService';

// Apparatus categories are a controlled vocabulary, not free text. The picker and
// the validation both come from this collection, so the only way a bad category
// can reach the database is by skipping the API entirely.
export const ApparatusCategoryService = {
  list(includeInactive = false) {
    return ApparatusCategoryRepository.list(includeInactive ? {} : { active: true });
  },

  async create(input: { name: string; description?: string }, actorId: string) {
    const name = input.name.trim();
    const existing = await ApparatusCategoryRepository.findByName(name);
    if (existing) {
      throw new AppError(ErrorCodes.CONFLICT, `Category "${name}" already exists`, 409);
    }

    const session = await mongoose.startSession();
    try {
      let created: any;
      await session.withTransaction(async () => {
        created = await ApparatusCategoryRepository.create(
          {
            categoryId: newId(),
            name,
            description: input.description?.trim() || undefined,
            active: true,
          },
          session,
        );
      });
      await AuditService.record({
        actorId,
        action: 'APPARATUS_CATEGORY_CREATE',
        entityType: 'apparatusCategory',
        entityId: created.categoryId,
        newValues: { name: created.name },
      });
      return created;
    } finally {
      await session.endSession();
    }
  },

  /**
   * Retire a category from the picker without deleting it: existing apparatus
   * keeps its reference and its history stays readable.
   */
  async deactivate(categoryId: string, actorId: string) {
    const cat = await ApparatusCategoryRepository.findById(categoryId);
    if (!cat) {
      throw new NotFoundError(ErrorCodes.NOT_FOUND, 'Apparatus category not found');
    }
    cat.active = false;
    await cat.save();
    await AuditService.record({
      actorId,
      action: 'APPARATUS_CATEGORY_DEACTIVATE',
      entityType: 'apparatusCategory',
      entityId: categoryId,
      oldValues: { active: true },
      newValues: { active: false },
    });
    return cat;
  },

  /**
   * Resolve a categoryId to a live row, or refuse. Called on every apparatus
   * write so an unknown or retired id can never be persisted.
   */
  async resolve(categoryId: string) {
    const cat = await ApparatusCategoryRepository.findById(categoryId);
    if (!cat || !cat.active) {
      throw new AppError(
        ErrorCodes.APPARATUS_CATEGORY_INVALID,
        'Pick a category from the list. New categories are added by an administrator.',
        400,
      );
    }
    return cat;
  },

  /** Idempotent: only writes when the collection is empty. Safe to call at boot. */
  async ensureSeeded() {
    const existing = await ApparatusCategoryRepository.count({});
    if (existing > 0) return { seeded: false, count: existing };
    for (const c of DEFAULT_CATEGORY_NAMES) {
      await ApparatusCategoryRepository.create({ categoryId: newId(), ...c, active: true });
    }
    return { seeded: true, count: DEFAULT_CATEGORY_NAMES.length };
  },

  /**
   * Turn the name typed into the "Other" box into a real category row.
   *
   * Existing row first, so "glassware" typed twice reuses the one category
   * rather than creating a near-duplicate. The unique index on `name` makes two
   * staff doing this at once resolve on the retry instead of both winning.
   */
  async resolveOrCreate(name: string, actorId: string) {
    const wanted = name.trim().replace(/\s+/g, ' ');
    if (wanted.length < 2) {
      throw new AppError(
        ErrorCodes.APPARATUS_CATEGORY_INVALID,
        'Give the category a name of at least two characters.',
        400,
      );
    }
    const existing = await ApparatusCategoryRepository.findByName(wanted);
    if (existing) return existing;
    try {
      return await this.create({ name: wanted }, actorId);
    } catch (e: any) {
      // Lost a race on the unique name: the other writer's row is the right one.
      if (e?.code === 11000) {
        const raced = await ApparatusCategoryRepository.findByName(wanted);
        if (raced) return raced;
      }
      throw e;
    }
  },
};