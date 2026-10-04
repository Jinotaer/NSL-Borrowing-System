import { Request, Response } from 'express';
import { EquipmentService } from '../services/EquipmentService';
import { EquipmentRepository } from '../repositories/EquipmentRepository';
import { EquipmentUnitRepository } from '../repositories/EquipmentUnitRepository';
import { created, ok, paginated } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

export const EquipmentController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const page = parseInt(String(req.query.page || '1'), 10);
    const limit = Math.min(parseInt(String(req.query.limit || '20'), 10), 100);
    const filter: any = {};
    if (req.query.category) filter.category = req.query.category;
    if (req.query.active !== undefined) filter.active = req.query.active === 'true';
    const items = await EquipmentRepository.list(filter, page, limit);
    ok(res, items);
  }),
  create: asyncHandler(async (req: Request, res: Response) => {
    const eq = await EquipmentService.create(req.body, req.user!.userId);
    created(res, eq, 'Equipment created');
  }),
  archive: asyncHandler(async (req: Request, res: Response) => {
    const eq = await EquipmentService.archive(req.params.id, req.user!.userId);
    ok(res, eq, 'Equipment archived (history preserved)');
  }),
  addUnit: asyncHandler(async (req: Request, res: Response) => {
    const unit = await EquipmentService.addUnit(req.params.id, req.body, req.user!.userId);
    created(res, unit, 'Equipment unit registered with QR');
  }),
  unitsOf: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await EquipmentUnitRepository.listByEquipment(req.params.id));
  }),
};
