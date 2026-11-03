import { z } from 'zod';
import { MAX_BACKUP_BASE64_CHARS } from '../config/backup';

// The ZIP travels as base64 JSON so the same request works through the browser
// and the Electron IPC bridge, exactly like the inventory import workbook.
export const restoreBackupSchema = z.object({
  body: z.object({
    data: z.string().min(1).max(MAX_BACKUP_BASE64_CHARS),
  }),
});
