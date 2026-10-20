import { Request, Response } from 'express';
import { BorrowingService } from '../services/BorrowingService';
import { ReturnService } from '../services/ReturnService';
import { created, ok } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

export const BorrowingController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    const result = await BorrowingService.create(req.body, req.user!.userId, req.ip);
    created(res, result, 'Borrowing recorded successfully');
  }),
  getBatch: asyncHandler(async (req: Request, res: Response) => {
    const batch = await BorrowingService.getBatch(req.params.batchId);
    if (!batch) return res.status(404).json({ success: false, error: { code: 'BATCH_NOT_FOUND', message: 'Borrow batch not found' } });
    ok(res, batch);
  }),
  getOne: asyncHandler(async (req: Request, res: Response) => {
    const txn = await BorrowingService.getById(req.params.transactionId);
    if (!txn) return res.status(404).json({ success: false, error: { code: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found' } });
    ok(res, txn);
  }),
  lookupReturn: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await BorrowingService.lookupReturnByCode(req.params.code));
  }),
  overdue: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await BorrowingService.getOverdue());
  }),
  active: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await BorrowingService.getActive());
  }),
  returned: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await BorrowingService.getReturned());
  }),
  returnItems: asyncHandler(async (req: Request, res: Response) => {
    const record = await ReturnService.processReturn(req.params.transactionId, req.body, req.user!.userId);
    created(res, record, 'Return recorded successfully');
  }),
};
