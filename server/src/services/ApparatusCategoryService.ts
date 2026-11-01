import mongoose from 'mongoose';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import {
  isValidCategoryPrefix,
  newId,
  normalizeCategoryPrefix,
} from '../utils/ids';
import { ApparatusCategoryDoc, DEFAULT_CATEGORY_NAMES, LEGACY_OTHER_CATEGORY } from '../models/ApparatusCategory';
import { AuditService } from './AuditService';

export interface CreateCategoryInput {
  name: string;
  description?: string;
  /**
   * Optional two-letter barcode prefix. When omitted, one is derived from the
   * name and checked against the current vocabulary. The UI sends this for a
   * custom "Other" category so staff choose the label prefix explicitly.
   */
  codePrefix?: string;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function invalidPrefix(message: string): AppError {
  return new AppError(ErrorCodes.APPARATUS_CATEGORY_INVALID, message, 400);
}

function requireValidPrefix(raw: string): string {
  const prefix = normalizeCategoryPrefix(raw);
  if (!isValidCategoryPrefix(prefix)) {
    throw invalidPrefix('Category code must be two letters (for example BA or CA) and cannot be EQ.');
  }
  return prefix;
}

/**
 * Pick a free two-letter prefix. The first choice is the first two letters of
 * the name (Microbiology -> MI); collisions walk the two-letter space rather
 * than silently reusing another category's barcode prefix.
 */
async function allocatePrefix(name: string, requested?: string): Promise<string> {
  if (requested?.trim()) {
    const prefix = requireValidPrefix(requested);
    const existing = await ApparatusCategoryRepository.findByPrefix(prefix);
    if (existing) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        `Category code ${prefix} is already used by "${existing.name}".`,
        409,
      );
    }
    return prefix;
  }

  const existing = await ApparatusCategoryRepository.list({});
  const taken = new Set(
    existing
      .map((c) => normalizeCategoryPrefix(String(c.codePrefix ?? '')))
      .filter((p) => p.length > 0),
  );
  const letters = name.replace(/[^A-Za-z]/g, '').toUpperCase();
  const firstLetter = letters[0] ?? 'X';
  const secondLetter = letters[1] ?? 'X';
  const base = `${firstLetter}${secondLetter}`;
  const candidates = [base];
  // Prefer the same initial (Glassware -> GA when GL is taken), then the same
  // second letter, then the full two-letter space.
  for (const second of ALPHABET) candidates.push(`${firstLetter}${second}`);
  for (const first of ALPHABET) candidates.push(`${first}${secondLetter}`);
  for (const first of ALPHABET) {
    for (const second of ALPHABET) candidates.push(`${first}${second}`);
  }
  const chosen = candidates.find((p) => !taken.has(p) && isValidCategoryPrefix(p));
  if (!chosen) {
    throw invalidPrefix('No two-letter category codes are left. Reuse an existing category.');
  }
  return chosen;
}

/** Backfill a pre-prefix category on first use; keeps old databases loadable. */
async function ensurePrefix(category: ApparatusCategoryDoc) {
  if (category.codePrefix && isValidCategoryPrefix(category.codePrefix)) return category;
  const known = DEFAULT_CATEGORY_NAMES.find(
    (d) => d.name.trim().toLowerCase() === String(category.name).trim().toLowerCase(),
  );
  const preferred = known?.codePrefix;
  let prefix: string;
  if (preferred) {
    const holder = await ApparatusCategoryRepository.findByPrefix(preferred);
    if (!holder || String(holder.categoryId) === String(category.categoryId)) {
      prefix = preferred;
    } else {
      prefix = await allocatePrefix(category.name);
    }
  } else {
    prefix = await allocatePrefix(category.name);
  }
  category.codePrefix = prefix;
  await category.save();
  return category;
}

// Apparatus categories are a controlled vocabulary, not free text. The picker and
// the validation both come from this collection, so the only way a bad category
// can reach the database is by skipping the API entirely.
export const ApparatusCategoryService = {
  async list(includeInactive = false) {
    await this.ensureSeeded();
    return ApparatusCategoryRepository.list(includeInactive ? {} : { active: true });
  },

  async create(input: CreateCategoryInput, actorId: string) {
    const name = input.name.trim();
    const existing = await ApparatusCategoryRepository.findByName(name);
    if (existing) {
      throw new AppError(ErrorCodes.CONFLICT, `Category "${name}" already exists`, 409);
    }
    const codePrefix = await allocatePrefix(name, input.codePrefix);

    const session = await mongoose.startSession();
    try {
      let created: any;
      await session.withTransaction(async () => {
        created = await ApparatusCategoryRepository.create(
          {
            categoryId: newId(),
            name,
            codePrefix,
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
        newValues: { name: created.name, codePrefix: created.codePrefix },
      });
      return created;
    } catch (e: any) {
      // The name and prefix indexes are the race backstop. Prefer the more
      // specific message when the prefix lost.
      if (e?.code === 11000) {
        const racedName = await ApparatusCategoryRepository.findByName(name);
        if (racedName) {
          throw new AppError(ErrorCodes.CONFLICT, `Category "${name}" already exists`, 409);
        }
        const racedPrefix = await ApparatusCategoryRepository.findByPrefix(codePrefix);
        if (racedPrefix) {
          throw new AppError(
            ErrorCodes.CONFLICT,
            `Category code ${codePrefix} is already used by "${racedPrefix.name}".`,
            409,
          );
        }
      }
      throw e;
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
    return ensurePrefix(cat);
  },

  /**
   * Category lookup for an existing apparatus catalog. Unlike `resolve`, this
   * accepts a retired category: restocking an existing catalog must not break
   * because an administrator retired the discipline from the picker.
   */
  async getForCatalog(categoryId: string) {
    const cat = await ApparatusCategoryRepository.findById(categoryId);
    if (!cat) {
      throw new AppError(
        ErrorCodes.APPARATUS_CATEGORY_INVALID,
        'This apparatus has no valid category. Choose one before adding stock.',
        400,
      );
    }
    return ensurePrefix(cat);
  },

  /** Idempotent: seeds defaults, fills prefixes and retires the legacy "Other" row. */
  async ensureSeeded() {
    const existing = await ApparatusCategoryRepository.list({});
    if (existing.length === 0) {
      for (const c of DEFAULT_CATEGORY_NAMES) {
        await ApparatusCategoryRepository.create({ categoryId: newId(), ...c, active: true });
      }
      return {
        seeded: true,
        count: DEFAULT_CATEGORY_NAMES.length,
        added: DEFAULT_CATEGORY_NAMES.length,
        backfilled: 0,
        retired: 0,
      };
    }

    // An old database may carry only the retired "Other" row. Add any default
    // disciplines it never had, but never revive a default the staff retired.
    const present = new Set(existing.map((c) => String(c.name).trim().toLowerCase()));
    const added: ApparatusCategoryDoc[] = [];
    for (const c of DEFAULT_CATEGORY_NAMES) {
      if (present.has(c.name.toLowerCase())) continue;
      const holder = await ApparatusCategoryRepository.findByPrefix(c.codePrefix);
      const codePrefix = holder ? await allocatePrefix(c.name) : c.codePrefix;
      added.push(await ApparatusCategoryRepository.create({
        categoryId: newId(),
        name: c.name,
        codePrefix,
        description: c.description,
        active: true,
      }));
    }

    // Give the seeded disciplines their documented prefixes first. Without this,
    // an unrelated pre-prefix category could claim BA before Biology does.
    const defaultRank = new Map(
      DEFAULT_CATEGORY_NAMES.map((c, index) => [c.name.trim().toLowerCase(), index]),
    );
    const ordered = [...existing, ...added].sort((a, b) => {
      const ra = defaultRank.get(String(a.name).trim().toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
      const rb = defaultRank.get(String(b.name).trim().toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });

    let backfilled = 0;
    for (const cat of ordered) {
      if (!cat.codePrefix || !isValidCategoryPrefix(cat.codePrefix)) {
        await ensurePrefix(cat);
        backfilled += 1;
      }
    }

    // Retire, never delete: apparatus already filed under "Other" must keep
    // resolving (editing and restocking a catalog accepts a retired category),
    // but the registration picker no longer offers it.
    const legacyOther = ordered.find(
      (c) =>
        c.active
        && String(c.name).trim().toLowerCase() === LEGACY_OTHER_CATEGORY.name.toLowerCase()
        && String(c.codePrefix ?? '').trim().toUpperCase() === LEGACY_OTHER_CATEGORY.codePrefix,
    );
    let retired = 0;
    if (legacyOther) {
      legacyOther.active = false;
      await legacyOther.save();
      retired = 1;
    }

    return {
      seeded: false,
      count: existing.length + added.length,
      added: added.length,
      backfilled,
      retired,
    };
  },

  /**
   * Turn the name typed into the "Other" box into a real category row.
   *
   * Existing row first, so "glassware" typed twice reuses the one category
   * rather than creating a near-duplicate. The unique index on `name` makes two
   * staff doing this at once resolve on the retry instead of both winning.
   */
  async resolveOrCreate(name: string, actorId: string, codePrefix?: string) {
    const wanted = name.trim().replace(/\s+/g, ' ');
    if (wanted.length < 2) {
      throw new AppError(
        ErrorCodes.APPARATUS_CATEGORY_INVALID,
        'Give the category a name of at least two characters.',
        400,
      );
    }
    const existing = await ApparatusCategoryRepository.findByName(wanted);
    if (existing) {
      // A retired row (the legacy "Other" catch-all) is not a valid target: it
      // would silently put new stock back into a category the picker dropped.
      if (!existing.active) {
        throw new AppError(
          ErrorCodes.APPARATUS_CATEGORY_INVALID,
          `"${existing.name}" is retired. Choose a different category name.`,
          400,
        );
      }
      return ensurePrefix(existing);
    }
    try {
      return await this.create({ name: wanted, codePrefix }, actorId);
    } catch (e: any) {
      // Lost a race on the unique name: the other writer's row is the right one.
      // `create` translates the raw duplicate-key error into AppError(CONFLICT),
      // so accept either shape and only resolve when the name actually exists.
      if (e?.code === 11000 || e?.code === ErrorCodes.CONFLICT) {
        const raced = await ApparatusCategoryRepository.findByName(wanted);
        if (raced) return ensurePrefix(raced);
      }
      throw e;
    }
  },
};
