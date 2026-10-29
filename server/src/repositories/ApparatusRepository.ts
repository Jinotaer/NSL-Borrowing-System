import { ClientSession } from 'mongoose';
import { ApparatusModel, ApparatusDoc } from '../models/Apparatus';
import {
  ApparatusGroup,
  QuantityBucket,
  QuantityBuckets,
  emptyQuantities,
  totalQuantity,
} from '../models/apparatusGroup';

const Q = 'group.quantities';

export const ApparatusRepository = {
  findByApparatusId(apparatusId: string, session?: ClientSession) {
    return ApparatusModel.findOne({ apparatusId }).session(session || null).exec();
  },
  findByCode(code: string, session?: ClientSession) {
    return ApparatusModel.findOne({ code: code.trim().toUpperCase() }).session(session || null).exec();
  },
  list(filter: Record<string, unknown>, page = 1, limit = 20, sort: Record<string, 1 | -1> = { name: 1 }) {
    return ApparatusModel.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  },
  // Used by the combined inventory endpoint.
  listAll(filter: Record<string, unknown>, sort: Record<string, 1 | -1> = { name: 1 }) {
    return ApparatusModel.find(filter).sort(sort).exec();
  },
  count(filter: Record<string, unknown>) {
    return ApparatusModel.countDocuments(filter).exec();
  },
  // Physical pieces on hand, not catalog rows. Missing pieces are tracked for
  // reporting but no longer exist in the group, so they are excluded here just
  // like `totalQuantity()` does.
  countUnits(filter: Record<string, unknown>) {
    return ApparatusModel.aggregate<{ total: number }>([
      { $match: filter },
      {
        $project: {
          total: {
            $add: [
              { $ifNull: [`$${Q}.pending`, 0] },
              { $ifNull: [`$${Q}.available`, 0] },
              { $ifNull: [`$${Q}.borrowed`, 0] },
              { $ifNull: [`$${Q}.damaged`, 0] },
              { $ifNull: [`$${Q}.maintenance`, 0] },
              { $ifNull: [`$${Q}.retired`, 0] },
            ],
          },
        },
      },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]).exec().then((rows) => rows[0]?.total ?? 0);
  },
  create(data: Record<string, unknown>, session?: ClientSession) {
    return ApparatusModel.create([data], { session }).then((docs) => docs[0]);
  },

  // ---- the one embedded group --------------------------------------------

  findByGroupCode(code: string, session?: ClientSession) {
    const normalized = code.trim().toUpperCase();
    return ApparatusModel.findOne({ 'group.code': normalized })
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, group: doc.group } : null));
  },

  findGroup(apparatusId: string, groupId: string, session?: ClientSession) {
    return ApparatusModel.findOne({ apparatusId, 'group.groupId': groupId })
      .session(session || null)
      .exec()
      .then((doc) => doc?.group ?? null);
  },

  /**
   * Claim `quantity` pieces atomically. The pending/opening gate is part of the
   * filter, so two tills cannot both borrow the last unit.
   */
  claimGroupAvailable(apparatusId: string, groupId: string, quantity: number, session?: ClientSession) {
    return ApparatusModel.findOneAndUpdate(
      {
        apparatusId,
        'group.groupId': groupId,
        'group.openingVerifiedAt': { $exists: true },
        [`${Q}.available`]: { $gte: quantity },
      },
      {
        $inc: {
          [`${Q}.available`]: -quantity,
          [`${Q}.borrowed`]: quantity,
        },
      },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, group: doc.group } : null));
  },

  /** Move returned pieces from `borrowed` into the requested bucket. */
  releaseGroupQuantity(
    apparatusId: string,
    groupId: string,
    quantity: number,
    to: QuantityBucket,
    session?: ClientSession,
  ) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId, 'group.groupId': groupId, [`${Q}.borrowed`]: { $gte: quantity } },
      {
        $inc: {
          [`${Q}.borrowed`]: -quantity,
          [`${Q}.${to}`]: quantity,
        },
      },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, group: doc.group } : null));
  },

  /** Stock added after verification is lendable immediately; before it, pending. */
  addGroupStock(
    apparatusId: string,
    quantity: number,
    bucket: QuantityBucket,
    notes: string | undefined,
    session?: ClientSession,
  ) {
    const $inc: Record<string, number> = { [`${Q}.${bucket}`]: quantity };
    const $set: Record<string, unknown> = { 'group.updatedAt': new Date() };
    if (notes) $set['group.notes'] = notes;
    return ApparatusModel.findOneAndUpdate({ apparatusId }, { $inc, $set }, { new: true })
      .session(session || null)
      .exec();
  },

  /**
   * Move every pending piece into the requested bucket and close the opening
   * count. Idempotent: a second call leaves an already-verified group alone.
   */
  verifyGroupOpening(
    apparatusId: string,
    to: Exclude<QuantityBucket, 'pending' | 'borrowed'>,
    actorId: string,
    session?: ClientSession,
  ) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId, 'group.openingVerifiedAt': { $exists: false } },
      [
        {
          $set: {
            [`group.quantities.${to}`]: {
              $add: [
                { $ifNull: [`$${Q}.${to}`, 0] },
                { $ifNull: [`$${Q}.pending`, 0] },
              ],
            },
            [`group.quantities.pending`]: 0,
            'group.openingVerifiedAt': new Date(),
            'group.openingVerifiedBy': actorId,
            'group.updatedAt': new Date(),
          },
        },
      ],
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  /** Rename a catalog and optionally move it to another active category. */
  updateCatalog(
    apparatusId: string,
    fields: { name: string; categoryId: string; category: string; unitLabel?: string; supplier?: string; dateIn?: string },
    session?: ClientSession,
  ) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId },
      { $set: { ...fields, 'group.updatedAt': new Date() } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  /** Zero every bucket when the whole group moves to the peer registry. */
  clearGroup(apparatusId: string, groupId: string, session?: ClientSession) {
    const zero = emptyQuantities();
    const $set: Record<string, unknown> = { 'group.updatedAt': new Date() };
    for (const [bucket, value] of Object.entries(zero)) {
      $set[`${Q}.${bucket}`] = value;
    }
    return ApparatusModel.findOneAndUpdate(
      { apparatusId, 'group.groupId': groupId },
      { $set },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  /** Replace the whole group balance (used only by an atomic move). */
  setGroupQuantities(
    apparatusId: string,
    groupId: string,
    quantities: QuantityBuckets,
    session?: ClientSession,
  ) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId, 'group.groupId': groupId },
      { $set: { [`${Q}`]: quantities, 'group.updatedAt': new Date() } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },
};

export type { ApparatusDoc, ApparatusGroup };
