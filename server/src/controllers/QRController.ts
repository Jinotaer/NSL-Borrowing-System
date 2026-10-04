import { Request, Response } from 'express';
import { QRService } from '../services/QRService';
import { ok } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

export const QRController = {
  lookup: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await QRService.lookup(req.params.qrCode));
  }),
  label: asyncHandler(async (req: Request, res: Response) => {
    const png = await QRService.labelPng(req.params.qrCode, req.params.qrCode);
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  }),
};
