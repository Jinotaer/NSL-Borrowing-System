import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';

// Dedicated unit façade (required by architecture spec). Borrowing/return flows
// go through atomic claim/release in the repository; this service covers lookups.
export const EquipmentUnitService = {
  getByQr(qrCode: string) {
    return EquipmentUnitRepository.findByQr(qrCode);
  },
  listByEquipment(equipmentId: string) {
    return EquipmentUnitRepository.listByEquipment(equipmentId);
  },
};
