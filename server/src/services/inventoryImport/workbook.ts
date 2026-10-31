import ExcelJS from 'exceljs';
import type {
  ChemicalForm,
  Field,
  ImportCategory,
  InventoryImportKind,
  ParsedValues,
  RawRow,
} from './types';
import {
  ALIASES,
  FIELD_LABELS,
  FIELD_ORDER,
  normalizeHeader,
  normalizeKey,
} from './aliases';

const MAX_COLUMNS = 50;
const HEADER_SCAN_ROWS = 10;
export const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function formatDate(value: Date): string {
  if (Number.isNaN(value.getTime())) return '';
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Cells arrive as strings, numbers, dates, rich text or formula results. The
// importer only cares about the visible value.
function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return formatDate(value);
  if (typeof value === 'object') {
    const cell = value as {
      richText?: { text?: string }[];
      text?: string;
      result?: unknown;
      error?: string;
    };
    if (Array.isArray(cell.richText)) {
      return cell.richText.map((part) => part.text ?? '').join('').trim();
    }
    if (typeof cell.text === 'string') return cell.text.trim();
    if (cell.result !== undefined && cell.result !== null) return cellText(cell.result);
    if (cell.error) return '';
  }
  return String(value).trim();
}

function detectDelimiter(line: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && counts[char] !== undefined) counts[char] += 1;
  }
  if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) return '\t';
  if (counts[';'] > counts[',']) return ';';
  return ',';
}

// Small CSV reader: quoted cells, escaped quotes, CRLF, and comma, semicolon or
// tab separation. Excel's "CSV UTF-8" export and a copied TSV both work.
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstBreak = clean.search(/[\r\n]/);
  const delimiter = detectDelimiter(firstBreak >= 0 ? clean.slice(0, firstBreak) : clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];
    if (quoted) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (char === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows;
}

export function mapHeaders(cells: string[], kind: InventoryImportKind) {
  const aliases = ALIASES[kind];
  const columns: Partial<Record<Field, number>> = {};
  const used = new Set<number>();

  for (const field of FIELD_ORDER) {
    const names = aliases[field];
    if (!names) continue;
    for (let index = 0; index < cells.length; index += 1) {
      if (used.has(index)) continue;
      const header = normalizeHeader(cells[index]);
      if (header && names.includes(header)) {
        columns[field] = index;
        used.add(index);
        break;
      }
    }
  }

  const headers: Record<string, string> = {};
  for (const [field, index] of Object.entries(columns) as [Field, number][]) {
    headers[FIELD_LABELS[field]] = cells[index].trim();
  }
  const ignoredHeaders = cells
    .map((cell, index) => ({ cell: cell.trim(), index }))
    .filter(({ cell, index }) => cell !== '' && !used.has(index))
    .map(({ cell }) => cell);

  return { columns, headers, ignoredHeaders };
}

export function findHeader(rows: RawRow[], kind: InventoryImportKind) {
  for (const row of rows.slice(0, HEADER_SCAN_ROWS)) {
    const map = mapHeaders(row.cells, kind);
    if (map.columns.name !== undefined) return { row, map };
  }
  return null;
}

export function readWorksheetRows(worksheet: ExcelJS.Worksheet): RawRow[] {
  const rows: RawRow[] = [];
  const width = Math.min(Math.max(worksheet.columnCount, 1), MAX_COLUMNS);
  for (let rowNumber = 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const excelRow = worksheet.getRow(rowNumber);
    const cells: string[] = [];
    for (let column = 1; column <= width; column += 1) {
      cells.push(cellText(excelRow.getCell(column).value));
    }
    if (!cells.some((cell) => cell !== '')) continue;
    rows.push({ rowNumber, cells });
  }
  return rows;
}

export function parseInteger(value: string): number | null {
  const clean = value.replace(/,/g, '').trim();
  if (!/^\d+$/.test(clean)) return null;
  const number = Number(clean);
  return Number.isSafeInteger(number) ? number : null;
}

export function parseAmount(value: string): { value: number; unit?: string } | null {
  const clean = value.replace(/,/g, '').trim();
  const match = clean.match(/^(\d+(?:\.\d+)?|\.\d+)\s*([a-zA-Z]+)?$/);
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  return { value: number, unit: match[2]?.toLowerCase() };
}

export function normaliseAmount(
  amount: { value: number; unit?: string },
  fallbackUnit: string,
): { value: number; form?: ChemicalForm; error?: string } {
  const unit = amount.unit || fallbackUnit.trim().toLowerCase();
  if (!unit) return { value: amount.value };
  if (['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'].includes(unit)) {
    return { value: amount.value, form: 'LIQUID' };
  }
  if (['l', 'liter', 'liters', 'litre', 'litres'].includes(unit)) {
    return { value: amount.value * 1000, form: 'LIQUID' };
  }
  if (['g', 'gram', 'grams', 'gm'].includes(unit)) {
    return { value: amount.value, form: 'POWDER' };
  }
  if (['kg', 'kilogram', 'kilograms'].includes(unit)) {
    return { value: amount.value * 1000, form: 'POWDER' };
  }
  if (['mg', 'milligram', 'milligrams'].includes(unit)) {
    return { value: amount.value / 1000, form: 'POWDER' };
  }
  return { value: amount.value, error: `Package size unit "${unit}" is not supported. Use mL or g.` };
}

export function optionalText(
  value: string,
  label: string,
  max: number,
  errors: string[],
): string | undefined {
  const clean = value.trim();
  if (!clean) return undefined;
  if (clean.length > max) errors.push(`${label} must be ${max} characters or fewer.`);
  return clean;
}

export function buildCategoryIndex(categories: ImportCategory[]) {
  const byName = new Map<string, ImportCategory>();
  const byPrefix = new Map<string, ImportCategory>();
  for (const category of categories) {
    byName.set(normalizeKey(category.name), category);
    if (category.codePrefix) byPrefix.set(category.codePrefix.trim().toUpperCase(), category);
  }
  return { byName, byPrefix };
}

export function resolveCategory(
  raw: string,
  index: ReturnType<typeof buildCategoryIndex>,
): ImportCategory | undefined {
  const clean = raw.trim();
  if (!clean) return undefined;
  return index.byName.get(normalizeKey(clean)) ?? index.byPrefix.get(clean.toUpperCase());
}

export function quantityLabel(kind: InventoryImportKind, values: ParsedValues, raw: string): string {
  if (kind === 'APPARATUS') {
    return values.quantity !== undefined
      ? `${values.quantity} ${values.unitLabel ?? 'pieces'}`
      : raw;
  }
  if (kind === 'CHEMICAL') {
    return values.packageSize !== undefined
      ? `${values.packageCount ?? 1} × ${values.packageSize} ${values.form === 'LIQUID' ? 'mL' : 'g'}`
      : raw;
  }
  return values.serialNumber ? `Serial ${values.serialNumber}` : '1 item';
}

export async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  // ExcelJS's typings declare their own ArrayBuffer-like Buffer; the runtime
  // accepts the Node Buffer from the request body.
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook;
}

export function sheetRowsForHeader(worksheet: ExcelJS.Worksheet): RawRow[] {
  const rows: RawRow[] = [];
  const width = Math.min(Math.max(worksheet.columnCount, 1), MAX_COLUMNS);
  for (let rowNumber = 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const excelRow = worksheet.getRow(rowNumber);
    const cells: string[] = [];
    for (let column = 1; column <= width; column += 1) {
      cells.push(cellText(excelRow.getCell(column).value));
    }
    if (!cells.some((cell) => cell !== '')) continue;
    rows.push({ rowNumber, cells });
    if (rows.length >= HEADER_SCAN_ROWS) break;
  }
  return rows;
}
