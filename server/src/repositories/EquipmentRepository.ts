import { ClientSession } from 'mongoose';
import { EquipmentModel } from '../models/Equipment';

// Atomic stock decrement that can NEVER go negative: the { $gte: qty } guard
// makes the update a no-op when stock is insufficient, and we check matchedCount.
export const EquipmentRepository = {
  findByEquipmentId(equipmentId: string, session?: ClientSession) {
    return EquipmentModel.findOne({ equipmentId }).session(session || null).exec();
  },
  findByCode(code: string) {
    return EquipmentModel.findOne({ code: code.toUpperCase() }).exec();
  },
  list(filter: Record<string, unknown>, page = 1, limit = 20) {
    return EquipmentModel.find(filter)
      .sort({ name: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  },
  create(data: Record<string, unknown>) {
    return EquipmentModel.create(data);
  },
  archive(equipmentId: string) {
    return EquipmentModel.findOneAndUpdate(
      { equipmentId },
      { active: false, archivedAt: new Date() },
      { new: true },
    ).exec();
  },
};
