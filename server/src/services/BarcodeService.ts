import bwipjs from 'bwip-js';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { AppError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { isEquipmentUnitCode, isValidCatalogCode, isValidCode, isChemicalCode } from '../utils/ids';
import { groupStatus, isGroupBorrowable, totalQuantity } from '../models/apparatusGroup';
import { ChemicalRepository } from '../repositories/ChemicalRepository';
import { chemicalView } from './ChemicalService';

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
// Only item codes are scannable (EQ-#### / BA-0001 / APP-#### legacy / CHM-####).
// An apparatus group code identifies the one container/group that is lent; a
// chemical code identifies one consumable product. A catalog code
// (EQG-#### / APPG-####) identifies a batch rather than an object, so it is
// rejected with an explanation instead of silently resolving.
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

    // Chemicals share the scanner with equipment and apparatus but have their
    // own registry and no return lifecycle.
    if (isChemicalCode(normalized)) {
      const chemical = await ChemicalRepository.findByCode(normalized);
      if (!chemical) {
        throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, 'No chemical for this code');
      }
      return {
        kind: 'CHEMICAL' as const,
        chemical: chemicalView(chemical),
        equipment: null,
        apparatus: null,
        borrowable: false,
        retired: !chemical.active,
      };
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
          quantity: 1,
          availableQuantity: unit.status === 'AVAILABLE' ? 1 : 0,
          borrowedQuantity: unit.status === 'BORROWED' ? 1 : 0,
          totalQuantity: 1,
          quantities: {
            pending: 0,
            available: unit.status === 'AVAILABLE' ? 1 : 0,
            borrowed: unit.status === 'BORROWED' ? 1 : 0,
            damaged: unit.status === 'DAMAGED' ? 1 : 0,
            maintenance: unit.status === 'MAINTENANCE' ? 1 : 0,
            missing: unit.status === 'LOST' ? 1 : 0,
            retired: unit.status === 'RETIRED' ? 1 : 0,
          },
          active: catalog.active,
          availableUnits: (catalog.units ?? []).filter((u: any) => u.status === 'AVAILABLE').length,
          totalUnits: (catalog.units ?? []).length,
        },
        apparatus: null,
        borrowable: catalog.active && unit.status === 'AVAILABLE',
        retired: unit.status === 'RETIRED',
      };
    }

    const found: any = await ApparatusRepository.findByGroupCode(normalized);
    if (!found) throw new NotFoundError(ErrorCodes.EQUIPMENT_NOT_FOUND, 'No apparatus for this code');
    const { catalog, group } = found;
    const quantities = group.quantities ?? {};
    const status = groupStatus(quantities, catalog.disposable);
    return {
      kind: 'APPARATUS' as const,
      apparatus: {
        apparatusId: catalog.apparatusId,
        unitId: group.groupId,
        code: group.code,
        catalogCode: catalog.code,
        name: catalog.name,
        category: catalog.category,
        categoryId: catalog.categoryId,
        status,
        disposable: Boolean(catalog.disposable),
        condition: quantities.damaged > 0 ? 'DAMAGED' : 'GOOD',
        quantity: totalQuantity(quantities),
        availableQuantity: quantities.available ?? 0,
        borrowedQuantity: quantities.borrowed ?? 0,
        pendingQuantity: quantities.pending ?? 0,
        totalQuantity: totalQuantity(quantities),
        quantities,
        openingVerified: Boolean(group.openingVerifiedAt),
        availableUnits: quantities.available ?? 0,
        totalUnits: totalQuantity(quantities),
      },
      equipment: null,
      borrowable: !catalog.disposable && isGroupBorrowable(group),
      retired: status === 'RETIRED',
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