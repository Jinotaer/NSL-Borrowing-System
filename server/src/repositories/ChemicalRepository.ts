import { ClientSession } from 'mongoose';
import { ChemicalModel, ChemicalDoc } from '../models/Chemical';

export const ChemicalRepository = {
  findByChemicalId(chemicalId: string, session?: ClientSession) {
    return ChemicalModel.findOne({ chemicalId }).session(session || null).exec();
  },
  findByCode(code: string, session?: ClientSession) {
    return ChemicalModel.findOne({ code: code.trim().toUpperCase() }).session(session || null).exec();
  },
  list(
    filter: Record<string, unknown>,
    page = 1,
    limit = 20,
    sort: Record<string, 1 | -1> = { name: 1 },
  ) {
    return ChemicalModel.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  },
  count(filter: Record<string, unknown>) {
    return ChemicalModel.countDocuments(filter).exec();
  },
  create(data: Partial<ChemicalDoc>, session?: ClientSession) {
    return ChemicalModel.create([data], { session }).then((docs) => docs[0]);
  },
  update(chemicalId: string, patch: Record<string, unknown>) {
    return ChemicalModel.findOneAndUpdate({ chemicalId }, { $set: patch }, { new: true }).exec();
  },
  /**
   * Deduct only when the chemical is still active and enough remains. The
   * caller's condition is part of the update filter, so two tills cannot both
   * take the last millilitre.
   */
  deduct(chemicalId: string, amountMilli: number, session?: ClientSession) {
    return ChemicalModel.findOneAndUpdate(
      { chemicalId, active: true, remainingMilli: { $gte: amountMilli } },
      { $inc: { remainingMilli: -amountMilli } },
      { new: true },
    )
      .session(session || null)
      .exec();
  },
  add(
    chemicalId: string,
    amountMilli: number,
    session?: ClientSession,
    setFields?: Record<string, unknown>,
  ) {
    return ChemicalModel.findOneAndUpdate(
      { chemicalId, active: true },
      { $inc: { remainingMilli: amountMilli }, ...(setFields ? { $set: setFields } : {}) },
      { new: true },
    )
      .session(session || null)
      .exec();
  },
};

export type { ChemicalDoc };
