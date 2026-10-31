import { Request, Response } from 'express';
import { ApparatusService } from '../services/ApparatusService';
import { ApparatusCategoryService } from '../services/ApparatusCategoryService';
import { ApparatusRepository } from '../repositories/ApparatusRepository';
import { InventoryService } from '../services/InventoryService';
import { BarcodeService } from '../services/BarcodeService';
import { RegistryItemService } from '../services/RegistryItemService';
import { ItemKind } from '../utils/ids';
import { created, ok, paginated } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';
import { escapeRegex } from './EquipmentController';

const MAX_LIMIT = 100;

// The APPARATUS registry only: containers and tools. Peer of Equipment — there is
// no parent lookup, because apparatus is not "a unit of" an instrument.
export const ApparatusController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(
      Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20),
      MAX_LIMIT,
    );

    const filter: Record<string, unknown> = {};
    if (req.query.categoryId) filter.categoryId = String(req.query.categoryId).trim();
    // The name snapshot stays filterable so existing links and saved views work.
    if (req.query.category) filter.category = String(req.query.category).trim();
    // The group balance is the status. The combined inventory view filters on
    // the computed group status; this raw list supports the same common buckets.
    if (req.query.status) {
      const status = String(req.query.status);
      if (status === 'PENDING_VERIFICATION') filter['group.quantities.pending'] = { $gt: 0 };
      else if (status === 'AVAILABLE') filter['group.quantities.available'] = { $gt: 0 };
      else if (status === 'BORROWED') filter['group.quantities.borrowed'] = { $gt: 0 };
      else if (status === 'DAMAGED') filter['group.quantities.damaged'] = { $gt: 0 };
      else if (status === 'MAINTENANCE') filter['group.quantities.maintenance'] = { $gt: 0 };
      else if (status === 'LOST') filter['group.quantities.missing'] = { $gt: 0 };
      else if (status === 'RETIRED') filter['group.quantities.retired'] = { $gt: 0 };
      else if (status === 'DISPOSABLE') filter.disposable = true;
    }

    const q = String(req.query.search || '').trim();
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      // Apparatus has no serial number: name, catalog code, or group code.
      filter.$or = [{ name: rx }, { code: rx }, { 'group.code': rx }];
    }

    const [items, total] = await Promise.all([
      ApparatusRepository.list(filter, page, limit),
      ApparatusRepository.count(filter),
    ]);
    paginated(res, items, page, limit, total);
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const ap = await ApparatusService.create(
      {
        name: req.body.name,
        categoryId: req.body.categoryId,
        otherCategory: req.body.otherCategory,
        otherCategoryPrefix: req.body.otherCategoryPrefix,
        unitLabel: req.body.unitLabel,
        supplier: req.body.supplier,
        dateIn: req.body.dateIn,
        description: req.body.description,
        initialQuantity: req.body.initialQuantity,
        condition: req.body.condition,
        disposable: req.body.disposable,
      },
      req.user!.userId,
    );
    created(res, ap, 'Apparatus group created');
  }),

  addUnits: asyncHandler(async (req: Request, res: Response) => {
    const count = Number(req.body.count);
    const catalog = await ApparatusService.addUnits(
      req.params.id,
      {
        count: req.body.count,
        condition: req.body.condition,
      },
      req.user!.userId,
    );
    created(res, catalog, `${count} item(s) added to ${catalog.group.code}`);
  }),

  verifyOpening: asyncHandler(async (req: Request, res: Response) => {
    const catalog = await ApparatusService.verifyOpening(
      req.params.id,
      { condition: req.body?.condition },
      req.user!.userId,
    );
    ok(res, catalog, 'Opening count verified');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await ApparatusService.getById(req.params.id));
  }),

};

// Apparatus categories: a controlled vocabulary, read by everyone who registers
// apparatus, written by ADMIN only.
export const ApparatusCategoryController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const includeInactive = req.query.includeInactive === 'true';
    ok(res, await ApparatusCategoryService.list(includeInactive));
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const cat = await ApparatusCategoryService.create(
      {
        name: req.body.name,
        description: req.body.description,
        codePrefix: req.body.codePrefix,
      },
      req.user!.userId,
    );
    created(res, cat, 'Apparatus category created');
  }),

  deactivate: asyncHandler(async (req: Request, res: Response) => {
    const cat = await ApparatusCategoryService.deactivate(req.params.id, req.user!.userId);
    ok(res, cat, 'Apparatus category retired (existing records keep their reference)');
  }),
};

// The combined inventory view — equipment AND apparatus in one list, which is
// what the borrow flow and the main Inventory page actually need.
export const InventoryItemsController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const kindParam = String(req.query.kind || 'ALL').toUpperCase();
    const kind = (['EQUIPMENT', 'APPARATUS', 'ALL'] as const).includes(kindParam as any)
      ? (kindParam as 'EQUIPMENT' | 'APPARATUS' | 'ALL')
      : 'ALL';

    // Sorting happens server-side alongside the paging, so the header order the
    // client shows is the order the whole result set is actually in.
    const sortParam = String(req.query.sort || 'code').toLowerCase();
    const sort = (['code', 'name'] as const).includes(sortParam as any)
      ? (sortParam as 'code' | 'name')
      : 'code';
    const dir = String(req.query.dir || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';

    const result = await InventoryService.listItems({
      search: req.query.search ? String(req.query.search) : undefined,
      kind,
      status: req.query.status ? String(req.query.status) : undefined,
      page: req.query.page ? parseInt(String(req.query.page), 10) : undefined,
      limit: req.query.limit ? parseInt(String(req.query.limit), 10) : undefined,
      sort,
      dir,
    });
    paginated(res, result.items, result.page, result.limit, result.total);
  }),

  // Edit one item, optionally moving it to the other registry. The service
  // mints the destination code and cleans up the source catalog atomically.
  updateUnit: asyncHandler(async (req: Request, res: Response) => {
    const result = await RegistryItemService.updateUnit(
      req.params.itemKind as ItemKind,
      req.params.itemId,
      req.params.unitId,
      {
        name: req.body.name,
        targetKind: req.body.targetKind,
        serialNumber: req.body.serialNumber,
        categoryId: req.body.categoryId,
        otherCategory: req.body.otherCategory,
        otherCategoryPrefix: req.body.otherCategoryPrefix,
        supplier: req.body.supplier,
        dateIn: req.body.dateIn,
        unitLabel: req.body.unitLabel,
        disposable: req.body.disposable,
      },
      req.user!.userId,
    );
    ok(res, result, result.moved ? 'Item moved' : 'Item updated');
  }),

  lookup: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await BarcodeService.lookup(req.params.code));
  }),

  label: asyncHandler(async (req: Request, res: Response) => {
    const png = await BarcodeService.labelPng(req.params.code);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(png);
  }),
};