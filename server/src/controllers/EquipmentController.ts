import { Request, Response } from 'express';
import { EquipmentService } from '../services/EquipmentService';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { created, ok, paginated } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

const MAX_LIMIT = 100;

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const EquipmentController = {
  // The EQUIPMENT registry only: instruments and machines. `category` is gone.
  // Rows are catalogs; each carries a rollup across its units.
  list: asyncHandler(async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(
      Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20),
      MAX_LIMIT,
    );

    const filter: Record<string, unknown> = {};
    if (req.query.active !== undefined) filter.active = req.query.active === 'true';
    // A catalog has no status of its own, so this matches catalogs holding at
    // least one unit in that state.
    if (req.query.status) filter.units = { $elemMatch: { status: String(req.query.status) } };

    const q = String(req.query.search || '').trim();
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: rx }, { code: rx }, { 'units.serialNumber': rx }, { 'units.code': rx }];
    }

    const [items, total] = await Promise.all([
      EquipmentRepository.list(filter, page, limit),
      EquipmentRepository.count(filter),
    ]);
    paginated(res, items, page, limit, total);
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const eq = await EquipmentService.create(
      {
        name: req.body.name,
        categoryId: req.body.categoryId,
        otherCategory: req.body.otherCategory,
        otherCategoryPrefix: req.body.otherCategoryPrefix,
        supplier: req.body.supplier,
        dateIn: req.body.dateIn,
        description: req.body.description,
        notes: req.body.notes,
        initialUnit: req.body.initialUnit,
      },
      req.user!.userId,
    );
    created(res, eq, 'Equipment catalog created');
  }),

  // Register the name once, then add units as stock arrives. Returns only the
  // newly minted units so the caller can print exactly those labels.
  addUnits: asyncHandler(async (req: Request, res: Response) => {
    const units = await EquipmentService.addUnits(
      req.params.id,
      {
        count: req.body.count,
        serials: req.body.serials,
        condition: req.body.condition,
        notes: req.body.notes,
      },
      req.user!.userId,
    );
    created(res, units, `${units.length} item(s) added`);
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await EquipmentService.getById(req.params.id));
  }),

  archive: asyncHandler(async (req: Request, res: Response) => {
    const eq = await EquipmentService.archive(req.params.id, req.user!.userId);
    ok(res, eq, 'Equipment archived (history preserved)');
  }),
};