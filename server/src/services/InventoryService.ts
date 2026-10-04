import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { InventoryMovementModel } from '../models/InventoryMovement';

// Read-model for dashboards: never mutates stock (writes go through Borrow/Return services).
export const InventoryService = {
  async overview() {
    const [equipments, activeTxns] = await Promise.all([
      EquipmentRepository.list({ active: true }, 1, 1000),
      BorrowingRepository.findActive(1000),
    ]);
    let borrowedUnits = 0;
    for (const t of activeTxns as any[]) {
      for (const i of t.items) {
        const outstanding = i.quantity - (i.returnedQuantity || 0);
        if (i.unitId && outstanding > 0) borrowedUnits += 1;
      }
    }
    return {
      totalEquipmentTypes: equipments.length,
      borrowedUnits,
      activeTransactions: activeTxns.length,
    };
  },
  movements(equipmentId: string, limit = 50) {
    return InventoryMovementModel.find({ equipmentId }).sort({ timestamp: -1 }).limit(limit).exec();
  },
  unitStatus(equipmentId: string) {
    return EquipmentUnitRepository.listByEquipment(equipmentId);
  },
};
