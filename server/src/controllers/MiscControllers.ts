import { Request, Response } from 'express';
import { UserService } from '../services/UserService';
import { InventoryService } from '../services/InventoryService';
import { ReportService } from '../services/ReportService';
import { AuditService } from '../services/AuditService';
import { SyncService } from '../services/SyncService';
import { SettingsService } from '../services/SettingsService';
import { BackupService } from '../services/BackupService';
import { created, ok } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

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

export const BackupController = {
  run: asyncHandler(async (req: Request, res: Response) => {
    created(res, await BackupService.runBackup(req.user!.userId), 'Backup completed');
  }),
  list: asyncHandler(async (_req: Request, res: Response) => { ok(res, BackupService.listBackups()); }),
};
