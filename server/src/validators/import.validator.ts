import { z } from 'zod';

// The workbook travels as base64 JSON so the same request works through the
// browser and the Electron IPC bridge. The raw file is capped at 5 MB in the
// service; base64 adds roughly a third, so the string cap sits above that.
export const importKindSchema = z.enum(['EQUIPMENT', 'APPARATUS', 'CHEMICAL']);

export const inventoryImportSchema = z.object({
  body: z.object({
    kind: importKindSchema,
    fileName: z.string().trim().min(1).max(255),
    data: z.string().min(1).max(8_000_000),
    sheetName: z.string().trim().max(120).optional(),
  }),
});
