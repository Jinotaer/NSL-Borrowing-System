import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ItemKind } from '../utils/ids';
import { groupStatus, totalQuantity } from '../models/apparatusGroup';

// Read-model for dashboards and the combined inventory list. Never mutates
// status — writes go through Borrowing/Return services.
export const InventoryService = {
  // Totals count PHYSICAL pieces, not catalog rows: "we own 9 microscopes" is a
  // sum over units; "we own 30 beakers" is the apparatus group balance.
  async overview() {
    const [equipment, apparatus, activeTxns] = await Promise.all([
      EquipmentRepository.countUnits({ active: true }),
      ApparatusRepository.countUnits({}),
      BorrowingRepository.findActive(1000),
    ]);
    let borrowedItems = 0;
    for (const t of activeTxns as any[]) {
      // One equipment transaction is one piece; an apparatus transaction may
      // cover several pieces and can be partially returned.
      const quantity = t.item?.quantity ?? 1;
      const returned = t.item?.returnedQuantity ?? 0;
      if (t.status === 'ACTIVE') borrowedItems += Math.max(0, quantity - returned);
    }
    return {
      totalEquipment: equipment,
      totalApparatus: apparatus,
      borrowedItems,
      activeTransactions: activeTxns.length,
    };
  },

  // The main inventory view: equipment AND apparatus in one list. Equipment is
  // one row per serialized unit. Apparatus is one row per group (one catalog,
  // one barcode) with its quantity balance.
  async listItems(opts: {
    search?: string;
    kind?: ItemKind | 'ALL';
    status?: string;
    page?: number;
    limit?: number;
    sort?: 'code' | 'name';
    dir?: 'asc' | 'desc';
  }) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(Math.max(1, opts.limit ?? 20), 100);
    const search = opts.search?.trim();

    const rx = search ? new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
    const matches = (...fields: (string | undefined)[]) =>
      !rx || fields.some((v) => typeof v === 'string' && rx.test(v));

    const [equipments, apparatus] = await Promise.all([
      opts.kind === 'APPARATUS' ? Promise.resolve([]) : EquipmentRepository.listAll({}),
      opts.kind === 'EQUIPMENT' ? Promise.resolve([]) : ApparatusRepository.listAll({}),
    ]);

    const equipmentRows = (doc: any) => {
      const units = doc.units ?? [];
      if (
        !matches(
          doc.code,
          doc.name,
          doc.description,
          ...units.map((u: any) => u.code),
          ...units.map((u: any) => u.serialNumber),
        )
      ) {
        return [];
      }
      return units.map((unit: any) => ({
        itemKind: 'EQUIPMENT' as const,
        itemId: doc.equipmentId,
        unitId: unit.unitId,
        code: unit.code,
        catalogCode: doc.code,
        name: doc.name,
        category: doc.category,
        categoryId: doc.categoryId,
        supplier: doc.supplier,
        dateIn: doc.dateIn,
        description: doc.description,
        notes: unit.notes ?? doc.notes,
        serialNumber: unit.serialNumber,
        status: unit.status,
        condition: unit.condition,
        quantity: 1,
        totalQuantity: 1,
        availableQuantity: unit.status === 'AVAILABLE' ? 1 : 0,
        borrowedQuantity: unit.status === 'BORROWED' ? 1 : 0,
        quantities: {
          available: unit.status === 'AVAILABLE' ? 1 : 0,
          borrowed: unit.status === 'BORROWED' ? 1 : 0,
          damaged: unit.status === 'DAMAGED' ? 1 : 0,
          maintenance: unit.status === 'MAINTENANCE' ? 1 : 0,
          missing: unit.status === 'LOST' ? 1 : 0,
          retired: unit.status === 'RETIRED' ? 1 : 0,
          pending: 0,
        },
        active: doc.active,
        archivedAt: doc.archivedAt,
        createdAt: unit.createdAt ?? doc.createdAt,
      }));
    };

    const apparatusRows = (doc: any) => {
      const group = doc.group;
      if (!group) return [];
      const quantities = group.quantities ?? {};
      if (
        !matches(
          doc.code,
          group.code,
          doc.name,
          doc.category,
          doc.description,
          group.notes,
        )
      ) {
        return [];
      }
      const status = groupStatus(quantities);
      return [{
        itemKind: 'APPARATUS' as const,
        itemId: doc.apparatusId,
        unitId: group.groupId,
        code: group.code,
        catalogCode: doc.code,
        category: doc.category,
        categoryId: doc.categoryId,
        trackingMethod: 'QUANTITY' as const,
        name: doc.name,
        unitLabel: doc.unitLabel || 'pieces',
        supplier: doc.supplier,
        dateIn: doc.dateIn,
        description: doc.description,
        notes: group.notes ?? doc.notes,
        status,
        condition: quantities.damaged > 0 ? 'DAMAGED' : 'GOOD',
        quantity: totalQuantity(quantities),
        totalQuantity: totalQuantity(quantities),
        availableQuantity: quantities.available ?? 0,
        borrowedQuantity: quantities.borrowed ?? 0,
        pendingQuantity: quantities.pending ?? 0,
        quantities,
        openingVerified: Boolean(group.openingVerifiedAt),
        openingVerifiedAt: group.openingVerifiedAt ?? null,
        active: true,
        archivedAt: undefined,
        createdAt: group.createdAt ?? doc.createdAt,
      }];
    };

    let rows: any[] = [
      ...equipments.map(equipmentRows),
      ...apparatus.map(apparatusRows),
    ].flat().filter(Boolean);

    if (opts.status) {
      rows = rows.filter((r) => r.status === opts.status);
    }

    // Sort before slicing, so "sort by name" means name order across the whole
    // result set rather than within one page. Code is the tiebreaker for name so
    // the order is total and two pages never disagree.
    const dir = opts.dir === 'desc' ? -1 : 1;
    const byName = opts.sort === 'name';
    rows.sort((a, b) => {
      const cmp = byName
        ? a.name.localeCompare(b.name) || a.code.localeCompare(b.code)
        : a.code.localeCompare(b.code);
      return cmp * dir;
    });

    const total = rows.length;
    const items = rows.slice((page - 1) * limit, page * limit);
    return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  },

  /** Movement history for a catalog, optionally narrowed to one unit/group. */
  movements(itemId: string, limit = 50, unitId?: string) {
    return InventoryMovementModel.find(unitId ? { itemId, unitId } : { itemId })
      .sort({ timestamp: -1 })
      .limit(limit)
      .exec();
  },
};
