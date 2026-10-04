import QRCode from 'qrcode';
import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { isValidUnitQr } from '../utils/ids';

// QR is a lookup key, not a secret. Scanner acts as keyboard wedge → frontend
// sends the decoded string to GET /units/qr/:qrCode.
export const QRService = {
  async lookup(qrCode: string) {
    const normalized = qrCode.trim().toUpperCase();
    if (!isValidUnitQr(normalized)) {
      throw new AppError(ErrorCodes.INVALID_QR, 'Invalid QR format. Expected LT-UNIT-XXXXXX', 400);
    }
    const unit: any = await EquipmentUnitRepository.findByQr(normalized);
    if (!unit) throw new NotFoundError(ErrorCodes.EQUIPMENT_UNIT_NOT_FOUND, 'No equipment unit for this QR');
    const equipment = await EquipmentRepository.findByEquipmentId(unit.equipmentId);
    return {
      unit: { unitId: unit.unitId, qrCode: unit.qrCode, status: unit.status, condition: unit.condition, serialNumber: unit.serialNumber },
      equipment: equipment ? { equipmentId: equipment.equipmentId, code: equipment.code, name: equipment.name, category: equipment.category } : null,
      borrowable: unit.status === 'AVAILABLE',
      retired: unit.status === 'RETIRED',
    };
  },
  async labelPng(qrCode: string, label: string): Promise<Buffer> {
    // Returns PNG buffer; controller streams it with image/png content type.
    return QRCode.toBuffer(qrCode, { width: 300, margin: 2 });
  },
};
