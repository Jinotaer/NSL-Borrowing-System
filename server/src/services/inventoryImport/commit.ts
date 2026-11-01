import { AppError } from '../../errors/AppError';
import { EquipmentService } from '../EquipmentService';
import { ApparatusService } from '../ApparatusService';
import { ChemicalService } from '../ChemicalService';
import type {
  ImportCommitResult,
  ImportPreviewResult,
  InventoryImportKind,
} from './types';
import { loadCategories, parseInventoryFile } from './parseInventoryFile';
import { loadExistingKeys } from './duplicates';

function errorMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  if (error instanceof Error && /duplicate key/i.test(error.message)) {
    return 'A code or serial number conflicts with an existing record.';
  }
  return 'This row could not be saved. Check its values and try again.';
}

export async function preview(input: {
  kind: InventoryImportKind;
  fileName: string;
  data: string;
  sheetName?: string;
}): Promise<ImportPreviewResult> {
  const buffer = Buffer.from(input.data, 'base64');
  const [categories, existing] = await Promise.all([loadCategories(), loadExistingKeys(input.kind)]);
  const parsed = await parseInventoryFile(
    buffer,
    input.fileName,
    input.kind,
    categories,
    input.sheetName,
    existing,
  );
  return parsed.preview;
}

export async function commit(input: {
  kind: InventoryImportKind;
  fileName: string;
  data: string;
  sheetName?: string;
}, actorId: string, workstation?: string): Promise<ImportCommitResult> {
  const buffer = Buffer.from(input.data, 'base64');
  const [categories, existing] = await Promise.all([loadCategories(), loadExistingKeys(input.kind)]);
  const parsed = await parseInventoryFile(
    buffer,
    input.fileName,
    input.kind,
    categories,
    input.sheetName,
    existing,
  );

  const failed: ImportCommitResult['failed'] = [];
  const labels: ImportCommitResult['labels'] = [];
  let created = 0;

  for (const row of parsed.rows) {
    if (row.errors.length > 0) {
      failed.push({
        rowNumber: row.rowNumber,
        name: row.values.name,
        message: row.errors.join(' '),
      });
      continue;
    }
    try {
      const values = row.values;
      if (input.kind === 'EQUIPMENT') {
        const equipment = await EquipmentService.create(
          {
            name: values.name,
            categoryId: values.categoryId,
            supplier: values.supplier,
            dateIn: values.dateIn,
            description: values.description,
            initialUnit: {
              serialNumber: values.serialNumber,
              condition: values.condition,
            },
          },
          actorId,
        );
        const unit = equipment.units?.[0];
        if (unit) {
          labels.push({
            code: unit.code,
            name: values.name,
            ...(unit.serialNumber ? { serialNumber: unit.serialNumber } : {}),
          });
        }
      } else if (input.kind === 'APPARATUS') {
        const apparatus = await ApparatusService.create(
          {
            name: values.name,
            categoryId: values.categoryId!,
            unitLabel: values.unitLabel,
            supplier: values.supplier,
            dateIn: values.dateIn,
            description: values.description,
            initialQuantity: values.quantity,
            condition: values.condition,
            disposable: values.disposable,
          },
          actorId,
        );
        // An imported opening count is treated as already counted, so it can
        // be borrowed immediately instead of waiting for a manual check.
        await ApparatusService.verifyOpening(
          apparatus.apparatusId,
          { condition: values.condition },
          actorId,
        );
        labels.push({ code: apparatus.group.code, name: values.name });
      } else {
        const chemical = await ChemicalService.create(
          {
            name: values.name,
            specification: values.specification,
            form: values.form!,
            packageLabel: values.packageLabel!,
            packageSize: values.packageSize!,
            packageCount: values.packageCount!,
            casNumber: values.casNumber,
            supplier: values.supplier,
            dateIn: values.dateIn,
            expirationDate: values.expirationDate,
          },
          actorId,
          workstation,
        );
        labels.push({ code: chemical.code, name: values.name });
      }
      created += 1;
    } catch (error) {
      failed.push({
        rowNumber: row.rowNumber,
        name: row.values.name,
        message: errorMessage(error),
      });
    }
  }

  return { created, labels, failed };
}
