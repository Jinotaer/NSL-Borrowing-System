import { ClientSession } from 'mongoose';
import { EquipmentUnitModel } from '../models/EquipmentUnit';
import { UnitStatus } from '../types/domain';

export const EquipmentUnitRepository = {
  findByUnitId(unitId: string, session?: ClientSession) {
    return EquipmentUnitModel.findOne({ unitId }).session(session || null).exec();
  },
  findByQr(qrCode: string) {
    return EquipmentUnitModel.findOne({ qrCode: qrCode.toUpperCase() }).exec();
  },
  listByEquipment(equipmentId: string) {
    return EquipmentUnitModel.find({ equipmentId }).sort({ createdAt: -1 }).exec();
  },
  create(data: Record<string, unknown>) {
    return EquipmentUnitModel.create(data);
  },
  // Race-safe claim: only AVAILABLE units transition. Two concurrent borrows for
  // the same unit → exactly one matches, the other gets null → 409 UNAVAILABLE.
  claimAvailable(unitId: string, session?: ClientSession) {
    return EquipmentUnitModel.findOneAndUpdate(
      { unitId, status: 'AVAILABLE' },
      { status: 'BORROWED' },
      { new: true, session: session || undefined },
    ).exec();
  },
  releaseTo(unitId: string, to: UnitStatus, session?: ClientSession) {
    return EquipmentUnitModel.findOneAndUpdate(
      { unitId },
      { status: to },
      { new: true, session: session || undefined },
    ).exec();
  },
  setStatusByQr(qrCode: string, status: UnitStatus) {
    return EquipmentUnitModel.findOneAndUpdate({ qrCode }, { status }, { new: true }).exec();
  },
};
