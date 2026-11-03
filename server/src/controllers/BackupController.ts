import { Request, Response } from 'express';
import { BackupService } from '../services/BackupService';
import { AuditService } from '../services/AuditService';
import { asyncHandler } from '../middleware/errorHandler.middleware';
import { ok } from '../utils/response';

// Local-only backup and restore. Neither handler reads cloud settings or talks
// to Atlas; they touch the same MongoDB the API is already serving.
export const BackupController = {
  download: asyncHandler(async (req: Request, res: Response) => {
    const backup = await BackupService.create();

    await AuditService.record({
      actorId: req.user!.userId,
      action: 'BACKUP_DOWNLOAD',
      entityType: 'backup',
      entityId: backup.filename,
      metadata: { counts: backup.counts, bytes: backup.buffer.length },
      workstation: req.ip,
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${backup.filename}"`);
    // The ZIP contains every account and audit row; never let a proxy or the
    // renderer cache it.
    res.setHeader('Cache-Control', 'no-store');
    res.send(backup.buffer);
  }),

  restore: asyncHandler(async (req: Request, res: Response) => {
    const result = await BackupService.restore(req.body.data);

    await AuditService.record({
      actorId: req.user!.userId,
      action: 'BACKUP_RESTORE',
      entityType: 'backup',
      entityId: 'local',
      metadata: { restored: result.restored, total: result.total },
      workstation: req.ip,
    });

    ok(res, result, 'Backup restored');
  }),
};
