import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import { env } from '../config/env';
import { AuditService } from './AuditService';
import { logger } from '../utils/logger';

const sh = promisify(exec);

// mongodump-based local backup. Restores with mongorestore. Cloud copy = Atlas
// continuous backup + periodic atlas export (see docs/RECOVERY.md).
export const BackupService = {
  async runBackup(actorId = 'system') {
    const dir = path.resolve(env.BACKUP_DIRECTORY, `labtrack-${new Date().toISOString().slice(0, 10)}-${Date.now()}`);
    fs.mkdirSync(dir, { recursive: true });
    const uri = env.LOCAL_MONGODB_URI;
    try {
      await sh(`mongodump --uri="${uri}" --out="${dir}"`);
      await AuditService.record({ actorId, action: 'BACKUP_CREATE', entityType: 'backup', entityId: dir });
      logger.info({ dir }, 'Backup completed');
      return { dir, ok: true };
    } catch (err) {
      logger.error({ err }, 'Backup failed — is mongodump on PATH?');
      throw err;
    }
  },
  listBackups() {
    const base = path.resolve(env.BACKUP_DIRECTORY);
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base).map((d) => ({ name: d, path: path.join(base, d) }));
  },
};
