import { commit, preview } from './inventoryImport/commit';
import { template } from './inventoryImport/templates';

export { isImportKind } from './inventoryImport/types';
export { parseInventoryFile } from './inventoryImport/parseInventoryFile';
export type {
  ImportCategory,
  ImportCommitResult,
  ImportLabel,
  ImportPreviewResult,
  ImportPreviewRow,
  InventoryImportKind,
  ParsedImport,
  ParsedImportRow,
} from './inventoryImport/types';

export const InventoryImportService = {
  preview,
  commit,
  template,
};
