import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { BorrowingRepository } from '../repositories/BorrowingRepository';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ItemKind } from '../utils/ids';

// Read-model for dashboards and the combined inventory list. Never mutates
// status — writes go through Borrowing/Return services.
export const InventoryService = {
  // Totals count PHYSICAL items (units), not catalog rows: "we own 9
  // microscopes" is a sum over every catalog's units.
  async overview() {
    const [equipment, apparatus, activeTxns] = await Promise.all([
      EquipmentRepository.countUnits({ active: true }),
      ApparatusRepository.countUnits({}),
      BorrowingRepository.findActive(1000),
    ]);
    let borrowedItems = 0;
    for (const t of activeTxns as any[]) {
      // One BorrowingTransaction is one physical unit. Counting active
      // transactions is therefore the same as counting items out on loan.
      if (t.status === 'ACTIVE') borrowedItems += 1;
    }
    return {
      totalEquipment: equipment,
      totalApparatus: apparatus,
      borrowedItems,
      activeTransactions: activeTxns.length,
    };
  },

  // The main inventory view: equipment AND apparatus catalogs in one list. Both
  // registries are loaded, merged, sorted, then sliced — dataset sizes here are
  // lab-scale (hundreds), so this avoids a cross-collection join while keeping
  // the pagination maths correct. Each row reports a rollup across its units.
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

    // The combined inventory view is unit-level: every row is one physical
    // lendable item, so its code can be printed and scanned directly.
    const shape = (
      itemKind: ItemKind,
      itemId: string,
      doc: any,
      active: boolean,
      archivedAt?: Date,
    ) => {
      const units = doc.units ?? [];
      if (
        !matches(
          doc.code,
          doc.name,
          doc.category,
          doc.description,
          ...units.map((u: any) => u.code),
          ...units.map((u: any) => u.serialNumber),
        )
      ) {
        return null;
      }
      return units.map((unit: any) => ({
        itemKind,
        itemId,
        unitId: unit.unitId,
        code: unit.code,
        catalogCode: doc.code,
        // Apparatus-only, and equipment never carries either: no categoryId on
        // the equipment model and no tracking method on it either.
        category: itemKind === 'APPARATUS' ? doc.category : undefined,
        categoryId: itemKind === 'APPARATUS' ? doc.categoryId : undefined,
        trackingMethod: itemKind === 'APPARATUS' ? doc.trackingMethod : undefined,
        name: doc.name,
        description: doc.description,
        notes: unit.notes ?? doc.notes,
        serialNumber: unit.serialNumber,
        status: unit.status,
        condition: unit.condition,
        active,
        archivedAt,
        createdAt: unit.createdAt ?? doc.createdAt,
      }));
    };

    let rows: any[] = [
      ...equipments.map((e: any) => shape('EQUIPMENT', e.equipmentId, e, e.active, e.archivedAt)),
      ...apparatus.map((a: any) => shape('APPARATUS', a.apparatusId, a, true, undefined)),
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

  /** Movement history for a catalog, optionally narrowed to one unit. */
  movements(itemId: string, limit = 50, unitId?: string) {
    return InventoryMovementModel.find(unitId ? { itemId, unitId } : { itemId })
      .sort({ timestamp: -1 })
      .limit(limit)
      .exec();
  },
};
