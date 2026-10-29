import { ClientSession } from 'mongoose';
import { EquipmentModel, EquipmentDoc } from '../models/Equipment';
import { RegistryUnit } from '../models/registryUnit';
import { UnitStatus, Condition } from '../types/domain';

export const EquipmentRepository = {
  findByEquipmentId(equipmentId: string, session?: ClientSession) {
    return EquipmentModel.findOne({ equipmentId }).session(session || null).exec();
  },
  findByCode(code: string, session?: ClientSession) {
    return EquipmentModel.findOne({ code: code.trim().toUpperCase() }).session(session || null).exec();
  },
  /**
   * First catalog/unit already holding one of `serials`, so the service can
   * return a useful 409 before the unique index fires. Run it on the caller's
   * session so the check and the insert share a transaction.
   */
  async findSerialConflict(serials: string[], session?: ClientSession) {
    const wanted = serials.map((s) => s.trim()).filter(Boolean);
    if (wanted.length === 0) return null;
    const doc = await EquipmentModel.findOne({ 'units.serialNumber': { $in: wanted } })
      .select({ code: 1, units: 1 })
      .session(session || null)
      .lean()
      .exec();
    if (!doc) return null;
    const unit = doc.units?.find((u) => u.serialNumber && wanted.includes(u.serialNumber));
    return unit?.serialNumber ? { code: doc.code, serialNumber: unit.serialNumber } : null;
  },
  list(filter: Record<string, unknown>, page = 1, limit = 20, sort: Record<string, 1 | -1> = { name: 1 }) {
    return EquipmentModel.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  },
  // Used by the combined inventory endpoint, which needs every match sorted and
  // sliced itself across both registries.
  listAll(filter: Record<string, unknown>, sort: Record<string, 1 | -1> = { name: 1 }) {
    return EquipmentModel.find(filter).sort(sort).exec();
  },
  count(filter: Record<string, unknown>) {
    return EquipmentModel.countDocuments(filter).exec();
  },
  // Physical items, not catalogs: the dashboard answers "how many instruments
  // does the lab own", which is the sum of the units, not the row count.
  countUnits(filter: Record<string, unknown>) {
    return EquipmentModel.aggregate<{ total: number }>([
      { $match: filter },
      { $project: { total: { $size: { $ifNull: ['$units', []] } } } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]).exec().then((rows) => rows[0]?.total ?? 0);
  },
  create(data: Record<string, unknown>, session?: ClientSession) {
    return EquipmentModel.create([data], { session }).then((docs) => docs[0]);
  },

  // ---- units -------------------------------------------------------------

  /** Resolve a unit by its own code, plus the catalog that owns it. */
  findByUnitCode(code: string, session?: ClientSession) {
    const normalized = code.trim().toUpperCase();
    return EquipmentModel.findOne({ 'units.code': normalized })
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, unit: doc.units.find((u) => u.code === normalized)! } : null));
  },

  findUnit(equipmentId: string, unitId: string, session?: ClientSession) {
    return EquipmentModel.findOne({ equipmentId, 'units.unitId': unitId })
      .session(session || null)
      .exec()
      .then((doc) => (doc ? doc.units.find((u) => u.unitId === unitId)! : null));
  },

  /** Append units to a catalog in one atomic write (staff adding stock). */
  pushUnits(equipmentId: string, units: RegistryUnit[], session?: ClientSession) {
    return EquipmentModel.findOneAndUpdate(
      { equipmentId },
      { $push: { units: { $each: units } } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  /**
   * Atomic availability claim for ONE unit. The `$elemMatch` predicate plus the
   * positional `$` setter is a single-document update, so two concurrent
   * requests for the same unit can never both win — the loser gets null.
   * Siblings in the same catalog are untouched, so a batch of 20 stays lendable
   * while one is out.
   */
  claimUnitAvailable(equipmentId: string, unitId: string, session?: ClientSession) {
    return EquipmentModel.findOneAndUpdate(
      { equipmentId, active: true, units: { $elemMatch: { unitId, status: 'AVAILABLE' } } },
      { $set: { 'units.$.status': 'BORROWED' } },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? { catalog: doc, unit: doc.units.find((u) => u.unitId === unitId)! } : null));
  },

  releaseUnitTo(
    equipmentId: string,
    unitId: string,
    to: UnitStatus,
    conditionOrSession?: Condition | ClientSession,
    maybeSession?: ClientSession,
  ) {
    const condition = typeof conditionOrSession === 'string' ? conditionOrSession : undefined;
    const session = typeof conditionOrSession === 'object' && conditionOrSession !== null ? conditionOrSession : maybeSession;
    const $set: Record<string, unknown> = { 'units.$.status': to };
    if (condition) $set['units.$.condition'] = condition;

    return EquipmentModel.findOneAndUpdate(
      { equipmentId, units: { $elemMatch: { unitId } } },
      { $set },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? doc.units.find((u) => u.unitId === unitId)! : null));
  },

  setUnitCondition(equipmentId: string, unitId: string, to: Condition, session?: ClientSession) {
    return EquipmentModel.findOneAndUpdate(
      { equipmentId, 'units.unitId': unitId },
      { $set: { 'units.$.condition': to } },
      { new: true },
    )
      .session(session || null)
      .exec()
      .then((doc) => (doc ? doc.units.find((u) => u.unitId === unitId)! : null));
  },

  /**
   * Correct a unit's optional serial and its catalog's name in one atomic write.
   * Clearing the serial uses `$unset`, so the partial unique index stops seeing
   * the field instead of treating every blank serial as the same value.
   */
  updateUnit(
    equipmentId: string,
    unitId: string,
    fields: {
      name: string;
      serialNumber?: string;
      categoryId?: string;
      category?: string;
      supplier?: string;
      dateIn?: string;
    },
    session?: ClientSession,
  ) {
    const setFields: Record<string, unknown> = { name: fields.name };
    if (fields.categoryId !== undefined) setFields.categoryId = fields.categoryId;
    if (fields.category !== undefined) setFields.category = fields.category;
    if (fields.supplier !== undefined) setFields.supplier = fields.supplier;
    if (fields.dateIn !== undefined) setFields.dateIn = fields.dateIn;

    const update: Record<string, unknown> = { $set: setFields };
    if (fields.serialNumber) {
      (update.$set as Record<string, unknown>)['units.$.serialNumber'] = fields.serialNumber;
    } else {
      update.$unset = { 'units.$.serialNumber': 1 };
    }
    return EquipmentModel.findOneAndUpdate(
      { equipmentId, 'units.unitId': unitId },
      update,
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  /** Remove one physical item when it moves to the other registry. */
  pullUnit(equipmentId: string, unitId: string, session?: ClientSession) {
    return EquipmentModel.findOneAndUpdate(
      { equipmentId },
      { $pull: { units: { unitId } } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },

  archive(equipmentId: string, session?: ClientSession) {
    return EquipmentModel.findOneAndUpdate(
      { equipmentId },
      { active: false, archivedAt: new Date() },
      { new: true },
    )
      .session(session || null)
      .exec();
  },
};

export type { EquipmentDoc };
