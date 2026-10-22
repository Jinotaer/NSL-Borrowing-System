import bwipjs from 'bwip-js';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { isEquipmentUnitCode, isValidCatalogCode, isValidCode } from '../utils/ids';

// A barcode is a lookup key, not a secret. Scanners act as keyboard wedges, so
// the frontend sends the decoded string to GET /inventory/barcode/:code and the
// scanner stays a dumb HID device — no camera permission, no driver.
//
// Code 128 is the right symbology here: it is self-checking (the scanner
// validates the mod-103 checksum and rejects a misread rather than reporting a
// wrong item), it covers the full alphanumeric set our codes need, and it is
// what commodity USB scanners expect. `EQ-0001` is 7 characters, so the label
// stays small enough for a 30 x 15 mm sticker.
//
// Only UNIT codes are scannable (EQ-#### / BA-0001 / APP-#### legacy). A
// catalog code (EQG-#### / APPG-####) identifies a batch rather than an object,
// so it is rejected with an explanation instead of silently resolving to some
// unit.
export const BarcodeService = {
  async lookup(code: string) {
    const normalized = code.trim().toUpperCase();

    if (isValidCatalogCode(normalized)) {
      throw new AppError(
        ErrorCodes.INVALID_BARCODE,
        `${normalized} identifies a batch of items, not one item. Scan the barcode on the item itself.`,
        400,
      );
    }
    if (!isValidCode(normalized)) {
      throw new AppError(
        ErrorCodes.INVALID_BARCODE,
        'Invalid barcode format. Expected an item code like EQ-0001 or BA-0001.',
        400,
      );
    }

    if (isEquipmentUnitCode(normalized)) {
      const found: any = await EquipmentRepository.findByUnitCode(normalized);
      if (!found) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'No equipment for this code');
      const { catalog, unit } = found;
      return {
        kind: 'EQUIPMENT' as const,
        equipment: {
          equipmentId: catalog.equipmentId, // the catalog record
          unitId: unit.unitId, // the exact physical item that was scanned
          code: unit.code,
          catalogCode: catalog.code,
          name: catalog.name,
          serialNumber: unit.serialNumber,
          status: unit.status,
          condition: unit.condition,
          active: catalog.active,
          availableUnits: (catalog.units ?? []).filter((u: any) => u.status === 'AVAILABLE').length,
          totalUnits: (catalog.units ?? []).length,
        },
        apparatus: null,
        borrowable: catalog.active && unit.status === 'AVAILABLE',
        retired: unit.status === 'RETIRED',
      };
    }

    const found: any = await ApparatusRepository.findByUnitCode(normalized);
    if (!found) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'No apparatus for this code');
    const { catalog, unit } = found;
    return {
      kind: 'APPARATUS' as const,
      apparatus: {
        apparatusId: catalog.apparatusId,
        unitId: unit.unitId,
        code: unit.code,
        catalogCode: catalog.code,
        name: catalog.name,
        serialNumber: unit.serialNumber,
        status: unit.status,
        condition: unit.condition,
        availableUnits: (catalog.units ?? []).filter((u: any) => u.status === 'AVAILABLE').length,
        totalUnits: (catalog.units ?? []).length,
      },
      equipment: null,
      borrowable: unit.status === 'AVAILABLE',
      retired: unit.status === 'RETIRED',
    };
  },

  /**
   * Render the unit's own code as a Code 128 PNG. The controller streams it
   * with image/png; the client revokes the object URL after printing.
   *
   * Bars only — `includetext` is deliberately off because the label sheet and
   * the scan card both print the code themselves, directly below the image.
   * Baking it into the PNG as well printed it twice on every sticker.
   *
   * Sizes are in millimetres at `scale` pixels-per-mm, so the output lands
   * roughly 1:1 on the label when printed — no DPI guesswork in the browser.
   */
  async labelPng(code: string): Promise<Buffer> {
    return bwipjs.toBuffer({
      bcid: 'code128',
      text: code.trim().toUpperCase(),
      scale: 3, // px per mm — 3 keeps the narrow bars crisp, not antialiased away
      height: 12, // mm of bars
      includetext: false,
      padding: 4,
      backgroundcolor: 'FFFFFF',
    });
  },
};