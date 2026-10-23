import { Request, Response } from 'express';
import { UserService } from '../services/UserService';
import { UserRepository } from '../repositories/UserRepository';
import { InventoryService } from '../services/InventoryService';
import { ReportService } from '../services/ReportService';
import { AuditService } from '../services/AuditService';
import { SyncService } from '../services/SyncService';
import { SettingsService } from '../services/SettingsService';
import { created, ok } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';
import { ValidationError } from '../errors/AppError';

export const UserController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    created(res, await UserService.createStaff(req.body, req.user!.userId), 'User created');
  }),
  list: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await UserService.list(Number(req.query.page || 1), Number(req.query.limit || 20)));
  }),
  setActive: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await UserService.setActive(req.params.id, req.body.active, req.user!.userId));
  }),
  update: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await UserService.updateStaff(req.params.id, req.body, req.user!.userId), 'User updated');
  }),
  updateMe: asyncHandler(async (req: Request, res: Response) => {
    // Whitelist the self-service fields; role/active never pass through.
    const { fullName, idNumber, email } = req.body;
    ok(
      res,
      await UserService.updateStaff(req.user!.userId, { fullName, idNumber, email }, req.user!.userId),
      'Profile updated',
    );
  }),
  resetPassword: asyncHandler(async (req: Request, res: Response) => {
    ok(
      res,
      await UserService.resetPassword(req.params.id, req.body.newPassword, req.user!.userId),
      'Password reset',
    );
  }),
};

export const InventoryController = {
  overview: asyncHandler(async (_req: Request, res: Response) => { ok(res, await InventoryService.overview()); }),
  movements: asyncHandler(async (req: Request, res: Response) => {
    const unitId = req.query.unitId ? String(req.query.unitId) : undefined;
    ok(res, await InventoryService.movements(req.params.id, 50, unitId));
  }),
};

export const ReportController = {
  summary: asyncHandler(async (_req: Request, res: Response) => { ok(res, await ReportService.summary()); }),
  mostBorrowed: asyncHandler(async (_req: Request, res: Response) => { ok(res, await ReportService.mostBorrowed()); }),
  overdue: asyncHandler(async (_req: Request, res: Response) => { ok(res, await ReportService.overdueList()); }),
  monthlyItems: asyncHandler(async (req: Request, res: Response) => {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    const kind = req.query.kind as any;
    const search = req.query.search ? String(req.query.search) : undefined;
    ok(res, await ReportService.monthlyItemSummary({ year, month, kind, search }));
  }),
  semesterItems: asyncHandler(async (req: Request, res: Response) => {
    const start = req.query.start ? String(req.query.start) : undefined;
    const end = req.query.end ? String(req.query.end) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;
    ok(res, await ReportService.semesterItemSummary({ start, end, search }));
  }),
  monthlyItemsExcel: asyncHandler(async (req: Request, res: Response) => {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    const kind = req.query.kind as any;
    const semesterStart =
      typeof req.query.semesterStart === 'string' ? req.query.semesterStart : undefined;
    const semesterEnd =
      typeof req.query.semesterEnd === 'string' ? req.query.semesterEnd : undefined;
    if (kind === 'APPARATUS' && Boolean(semesterStart) !== Boolean(semesterEnd)) {
      throw new ValidationError('Provide both the semester start and end dates, or neither');
    }
    if (kind === 'APPARATUS' && semesterStart && semesterEnd && semesterStart > semesterEnd) {
      throw new ValidationError('Semester start must be on or before the semester end');
    }
    // The preparer is whoever is signed in -- never trust a client-supplied name
    // for the signature block. The reviewer comes from the export dialog.
    const actor = await UserRepository.findByPublicId(req.user!.userId);
    const reviewedBy =
      typeof req.query.reviewedBy === 'string' ? req.query.reviewedBy.trim().slice(0, 120) : undefined;
    const buf = await ReportService.monthlyItemSummaryExcel({
      year,
      month,
      kind,
      semesterStart,
      semesterEnd,
      preparedBy: actor?.fullName,
      reviewedBy: reviewedBy || undefined,
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="labtrack-monthly-summary-${year || new Date().getFullYear()}.xlsx"`);
    res.send(buf);
  }),
  excel: asyncHandler(async (_req: Request, res: Response) => {
    const buf = await ReportService.borrowingHistoryExcel();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="labtrack-borrowing-history.xlsx"');
    res.send(buf);
  }),
};

export const AuditController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await AuditService.list({ ...(req.query.action ? { action: req.query.action } : {}) }, Number(req.query.page || 1), 50));
  }),
};

export const SyncController = {
  status: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await SyncService.status());
  }),
  now: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await SyncService.now(), 'Sync cycle finished');
  }),
  retry: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await SyncService.retry(), 'Sync cycle finished');
  }),
  configure: asyncHandler(async (req: Request, res: Response) => {
    const result = SyncService.configure({
      url: req.body?.url,
      token: req.body?.token,
      enabled: req.body?.enabled,
      intervalMs: req.body?.intervalMs,
    });
    await AuditService.record({
      actorId: req.user!.userId,
      action: 'SYNC_CONFIGURE',
      entityType: 'sync',
      entityId: 'global',
      metadata: { configured: result.configured, enabled: result.enabled },
    });
    ok(res, result, 'Sync configuration updated');
  }),
};

export const SettingsController = {
  get: asyncHandler(async (_req: Request, res: Response) => { ok(res, await SettingsService.getAll()); }),
  update: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await SettingsService.update(req.params.key, req.body.value, req.user!.userId));
  }),
};
