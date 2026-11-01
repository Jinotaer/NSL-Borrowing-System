import ExcelJS from 'exceljs';
import { AppError } from '../../errors/AppError';
import { ErrorCodes } from '../../errors/codes';
import { ApparatusCategoryRepository } from '../../repositories/ApparatusCategoryRepository';
import { ApparatusCategoryService } from '../ApparatusCategoryService';
import type {
  ImportCategory,
  ImportPreviewResult,
  ImportPreviewRow,
  InventoryImportKind,
  ParsedImport,
  RawRow,
} from './types';
import { TEMPLATE_HEADERS } from './templates';
import {
  findHeader,
  loadWorkbook,
  OLE_MAGIC,
  parseDelimited,
  quantityLabel,
  readWorksheetRows,
  sheetRowsForHeader,
} from './workbook';
import { parseDataRows } from './parseDataRows';

/**
 * Parse an Excel/CSV file into preview rows. Pure except for the workbook
 * parser: categories are supplied by the caller so tests never touch MongoDB.
 */
export async function parseInventoryFile(
  buffer: Buffer,
  fileName: string,
  kind: InventoryImportKind,
  categories: ImportCategory[],
  requestedSheet?: string,
  existing?: Map<string, string>,
): Promise<ParsedImport> {
  if (buffer.length === 0) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'The file is empty.', 400);
  }
  if (buffer.subarray(0, OLE_MAGIC.length).equals(OLE_MAGIC)) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      `"${fileName}" is a legacy .xls file. Open it in Excel and use Save As → .xlsx, then import the new file.`,
      400,
    );
  }

  let sheetName: string;
  let sheetNames: string[];
  let rows: RawRow[];

  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (isZip) {
    let workbook: ExcelJS.Workbook;
    try {
      workbook = await loadWorkbook(buffer);
    } catch {
      // .xlsb, password-protected workbooks and renamed non-Excel files all
      // look like ZIPs but cannot be read by the xlsx parser.
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        `"${fileName}" could not be read as an Excel workbook. Use .xlsx, .xlsm or .csv.`,
        400,
      );
    }
    const sheets = workbook.worksheets;
    if (sheets.length === 0) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'The workbook has no sheets.', 400);
    }
    sheetNames = sheets.map((sheet) => sheet.name);

    let worksheet: ExcelJS.Worksheet | undefined;
    if (requestedSheet) {
      worksheet = sheets.find((sheet) => sheet.name === requestedSheet);
      if (!worksheet) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, `Sheet "${requestedSheet}" was not found in this file.`, 400);
      }
    } else {
      // Prefer the first sheet that actually looks like an inventory table, so
      // cover and instruction sheets do not get imported by accident.
      for (const sheet of sheets) {
        const header = findHeader(sheetRowsForHeader(sheet), kind);
        if (header) {
          worksheet = sheet;
          break;
        }
      }
      worksheet = worksheet ?? sheets.find((sheet) => sheet.rowCount > 0) ?? sheets[0];
    }
    sheetName = worksheet.name;
    rows = readWorksheetRows(worksheet);
  } else {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        `"${fileName}" is not a spreadsheet this importer can read. Use .xlsx, .xlsm or .csv.`,
        400,
      );
    }
    sheetName = 'CSV';
    sheetNames = ['CSV'];
    rows = parseDelimited(text)
      .map((cells, index) => ({ rowNumber: index + 1, cells }))
      .filter((row) => row.cells.some((cell) => cell !== ''));
  }

  if (rows.length === 0) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'The file has no rows.', 400);
  }

  const header = findHeader(rows, kind);
  if (!header) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      `No "Name" column was found on sheet "${sheetName}". Put the column headers in the first row (expected: ${TEMPLATE_HEADERS[kind].join(', ')}).`,
      400,
    );
  }

  const parsedRows = parseDataRows(rows, rows.indexOf(header.row), header.map, kind, categories, existing);
  const previewRows: ImportPreviewRow[] = parsedRows.map((row) => ({
    rowNumber: row.rowNumber,
    name: row.values.name,
    category: row.values.categoryName ?? '',
    quantity: quantityLabel(kind, row.values, ''),
    supplier: row.values.supplier ?? '',
    dateIn: row.values.dateIn ?? '',
    errors: row.errors,
  }));

  const preview: ImportPreviewResult = {
    sheetName,
    sheetNames,
    headers: header.map.headers,
    ignoredHeaders: header.map.ignoredHeaders,
    rows: previewRows,
    readyCount: previewRows.filter((row) => row.errors.length === 0).length,
    errorCount: previewRows.filter((row) => row.errors.length > 0).length,
  };

  return { preview, rows: parsedRows };
}

export async function loadCategories(): Promise<ImportCategory[]> {
  await ApparatusCategoryService.ensureSeeded();
  const categories = await ApparatusCategoryRepository.list({ active: true });
  return categories.map((category) => ({
    categoryId: category.categoryId,
    name: category.name,
    codePrefix: category.codePrefix,
  }));
}
