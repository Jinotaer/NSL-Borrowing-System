import { Request, Response } from 'express';
import { ChemicalService, chemicalView } from '../services/ChemicalService';
import { created, ok, paginated } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

const MAX_LIMIT = 100;

export const ChemicalController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(
      Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20),
      MAX_LIMIT,
    );
    const result = await ChemicalService.list({
      search: req.query.search ? String(req.query.search) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      page,
      limit,
    });
    paginated(res, result.items.map(chemicalView), result.page, result.limit, result.total);
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    ok(res, chemicalView(await ChemicalService.getById(req.params.chemicalId)));
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const chemical = await ChemicalService.create(req.body, req.user!.userId, req.ip);
    created(res, chemical, 'Chemical registered');
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const chemical = await ChemicalService.update(
      req.params.chemicalId,
      req.body,
      req.user!.userId,
      req.ip,
    );
    ok(res, chemical, 'Chemical updated');
  }),

  archive: asyncHandler(async (req: Request, res: Response) => {
    const chemical = await ChemicalService.archive(req.params.chemicalId, req.user!.userId, req.ip);
    ok(res, chemical, 'Chemical archived (usage history preserved)');
  }),

  restore: asyncHandler(async (req: Request, res: Response) => {
    const chemical = await ChemicalService.restore(req.params.chemicalId, req.user!.userId, req.ip);
    ok(res, chemical, 'Chemical restored to active stock');
  }),

  receive: asyncHandler(async (req: Request, res: Response) => {
    const result = await ChemicalService.receive(
      req.params.chemicalId,
      req.body,
      req.user!.userId,
      req.ip,
    );
    created(res, result, 'Stock received');
  }),

  adjust: asyncHandler(async (req: Request, res: Response) => {
    const result = await ChemicalService.adjust(
      req.params.chemicalId,
      req.body,
      req.user!.userId,
      req.ip,
    );
    ok(res, result, 'Stock adjusted');
  }),

  use: asyncHandler(async (req: Request, res: Response) => {
    const receipt = await ChemicalService.use(req.body, req.user!.userId, req.ip);
    created(res, receipt, 'Chemical usage recorded');
  }),

  listUsages: asyncHandler(async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(
      Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20),
      MAX_LIMIT,
    );
    const result = await ChemicalService.listUsages({
      search: req.query.search ? String(req.query.search) : undefined,
      page,
      limit,
    });
    paginated(res, result.items, result.page, result.limit, result.total);
  }),
};
