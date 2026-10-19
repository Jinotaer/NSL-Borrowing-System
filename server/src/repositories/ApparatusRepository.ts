import { ClientSession } from 'mongoose';
import { ApparatusModel, ApparatusDoc } from '../models/Apparatus';
import { RegistryUnit } from '../models/registryUnit';
import { UnitStatus, Condition } from '../types/domain';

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
  // Physical items, not catalogs — mirrors EquipmentRepository.countUnits.
  countUnits(filter: Record<string, unknown>) {
    return ApparatusModel.aggregate<{ total: number }>([
      { $match: filter },
      { $project: { total: { $size: { $ifNull: ['$units', []] } } } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]).exec().then((rows) => rows[0]?.total ?? 0);
  },
  create(data: Record<string, unknown>, session?: ClientSession) {
    return ApparatusModel.create([data], { session }).then((docs) => docs[0]);
  },

  // ---- units -------------------------------------------------------------

  findByUnitCode(code: string, session?: ClientSession) {
    const normalized = code.trim().toUpperCase();
    return ApparatusModel.findOne({ 'units.code': normalized })
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, unit: doc.units.find((u) => u.code === normalized)! } : null));
  },

  findUnit(apparatusId: string, unitId: string, session?: ClientSession) {
    return ApparatusModel.findOne({ apparatusId, 'units.unitId': unitId })
      .session(session || null)
      .exec()
      .then((doc) => (doc ? doc.units.find((u) => u.unitId === unitId)! : null));
  },

  pushUnits(apparatusId: string, units: RegistryUnit[], session?: ClientSession) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId },
      { $push: { units: { $each: units } } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  // Atomic claim of ONE unit; siblings in the same catalog are unaffected.
  claimUnitAvailable(apparatusId: string, unitId: string, session?: ClientSession) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId, units: { $elemMatch: { unitId, status: 'AVAILABLE' } } },
      { $set: { 'units.$.status': 'BORROWED' } },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, unit: doc.units.find((u) => u.unitId === unitId)! } : null));
  },

  releaseUnitTo(
    apparatusId: string,
    unitId: string,
    to: UnitStatus,
    conditionOrSession?: Condition | ClientSession,
    maybeSession?: ClientSession,
  ) {
    const condition = typeof conditionOrSession === 'string' ? conditionOrSession : undefined;
    const session = typeof conditionOrSession === 'object' && conditionOrSession !== null ? conditionOrSession : maybeSession;
    const $set: Record<string, unknown> = { 'units.$.status': to };
    if (condition) $set['units.$.condition'] = condition;

    return ApparatusModel.findOneAndUpdate(
      { apparatusId, units: { $elemMatch: { unitId } } },
      { $set },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? doc.units.find((u) => u.unitId === unitId)! : null));
  },

  setUnitCondition(apparatusId: string, unitId: string, to: Condition, session?: ClientSession) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId, 'units.unitId': unitId },
      { $set: { 'units.$.condition': to } },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? doc.units.find((u) => u.unitId === unitId)! : null));
  },

  /** Rename a catalog and optionally move it to another active category. */
  updateCatalog(
    apparatusId: string,
    fields: { name: string; categoryId: string; category: string },
    session?: ClientSession,
  ) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId },
      { $set: fields },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  /** Remove one physical item when it moves to the other registry. */
  pullUnit(apparatusId: string, unitId: string, session?: ClientSession) {
    return ApparatusModel.findOneAndUpdate(
      { apparatusId },
      { $pull: { units: { unitId } } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

};

export type { ApparatusDoc };
