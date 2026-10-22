import { ClientSession } from 'mongoose';
import { ApparatusCategoryModel, ApparatusCategoryDoc } from '../models/ApparatusCategory';

export const ApparatusCategoryRepository = {
  list(filter: Record<string, unknown> = {}) {
    return ApparatusCategoryModel.find(filter).sort({ name: 1 }).exec();
  },

  findById(categoryId: string, session?: ClientSession) {
    return ApparatusCategoryModel.findOne({ categoryId }).session(session || null).exec();
  },

  /**
   * Case- and spacing-insensitive lookup, so "  glassware " finds the "Glassware"
   * row instead of creating a near-duplicate beside it. Anchored and escaped, so
   * a name with regex characters in it cannot widen the match.
   */
  findByName(name: string, session?: ClientSession) {
    const wanted = name.trim().replace(/\s+/g, ' ');
    const rx = new RegExp(`^${wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    return ApparatusCategoryModel.findOne({ name: rx }).session(session || null).exec();
  },

  findByPrefix(codePrefix: string, session?: ClientSession) {
    return ApparatusCategoryModel.findOne({ codePrefix: codePrefix.trim().toUpperCase() })
      .session(session || null)
      .exec();
  },

  create(data: Record<string, unknown>, session?: ClientSession) {
    return ApparatusCategoryModel.create([data], { session }).then((docs) => docs[0]);
  },

  /** Resolve a whole batch of names to rows, for backfilling existing apparatus. */
  findByNames(names: string[]) {
    return ApparatusCategoryModel.find({ name: { $in: names } }).exec();
  },

  count(filter: Record<string, unknown>) {
    return ApparatusCategoryModel.countDocuments(filter).exec();
  },
};

export type { ApparatusCategoryDoc };