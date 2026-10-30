import { Request, Response } from 'express';
import { InventoryImportService, isImportKind } from '../services/InventoryImportService';
import { ValidationError } from '../errors/AppError';
import { asyncHandler } from '../middleware/errorHandler.middleware';
import { created, ok } from '../utils/response';

export const InventoryImportController = {
  preview: asyncHandler(async (req: Request, res: Response) => {
    const result = await InventoryImportService.preview(req.body);
    ok(res, result);
  }),

  commit: asyncHandler(async (req: Request, res: Response) => {
    const result = await InventoryImportService.commit(req.body, req.user!.userId, req.ip);
    created(res, result, `Imported ${result.created} item(s)`);
  }),

  template: asyncHandler(async (req: Request, res: Response) => {
    const kind = String(req.query.kind || '').toUpperCase();
    if (!isImportKind(kind)) {
      throw new ValidationError('Choose a valid inventory type.');
    }
    const buffer = await InventoryImportService.template(kind);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="labtrack-${kind.toLowerCase()}-import-template.xlsx"`,
    );
    res.send(buffer);
  }),
};
