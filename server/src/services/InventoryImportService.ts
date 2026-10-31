import ExcelJS from 'exceljs';
import { AppError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { ApparatusCategoryRepository } from '../repositories/ApparatusCategoryRepository';
import { EquipmentService } from './EquipmentService';
import { ApparatusService } from './ApparatusService';
import { ChemicalService } from './ChemicalService';
import type { Condition } from '../types/domain';

export type InventoryImportKind = 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL';

export interface ImportCategory {
  categoryId: string;
  name: string;
  codePrefix: string;
}

type ChemicalForm = 'LIQUID' | 'POWDER';

type Field =
  | 'name' | 'category' | 'supplier' | 'dateIn' | 'description' | 'condition'
  | 'serialNumber' | 'quantity' | 'unitLabel'
  | 'form' | 'packageLabel' | 'packageSize' | 'sizeUnit' | 'packageCount'
  | 'casNumber' | 'expirationDate' | 'location' | 'specification';

interface ParsedValues {
  name: string;
  categoryName?: string;
  categoryId?: string;
  serialNumber?: string;
  supplier?: string;
  dateIn?: string;
  description?: string;
  condition?: Condition;
  /** Apparatus only: the condition cell named Disposable. */
  disposable?: boolean;
  quantity?: number;
  unitLabel?: string;
  form?: ChemicalForm;
  packageLabel?: string;
  packageSize?: number;
  packageCount?: number;
  casNumber?: string;
  expirationDate?: string;
  location?: string;
  specification?: string;
}

export interface ParsedImportRow {
  rowNumber: number;
  values: ParsedValues;
  errors: string[];
}

export interface ImportPreviewRow {
  rowNumber: number;
  name: string;
  category: string;
  quantity: string;
  supplier: string;
  dateIn: string;
  errors: string[];
}

export interface ImportPreviewResult {
  sheetName: string;
  sheetNames: string[];
  headers: Record<string, string>;
  ignoredHeaders: string[];
  rows: ImportPreviewRow[];
  readyCount: number;
  errorCount: number;
}

export interface ParsedImport {
  preview: ImportPreviewResult;
  rows: ParsedImportRow[];
}

export interface ImportLabel {
  code: string;
  name: string;
  serialNumber?: string;
}

export interface ImportCommitResult {
  created: number;
  labels: ImportLabel[];
  failed: { rowNumber: number; name: string; message: string }[];
}

interface RawRow {
  rowNumber: number;
  cells: string[];
}

const MAX_COLUMNS = 50;
const HEADER_SCAN_ROWS = 10;
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const FIELD_LABELS: Record<Field, string> = {
  name: 'Name',
  category: 'Category',
  supplier: 'Supplier',
  dateIn: 'Date In',
  description: 'Description',
  condition: 'Condition',
  serialNumber: 'Serial Number',
  quantity: 'Quantity',
  unitLabel: 'Unit Label',
  form: 'Form',
  packageLabel: 'Package Label',
  packageSize: 'Package Size',
  sizeUnit: 'Unit',
  packageCount: 'Package Count',
  casNumber: 'CAS No.',
  expirationDate: 'Expiration Date',
  location: 'Location',
  specification: 'Specification',
};

const NAME_ALIASES = [
  'name', 'item', 'itemname', 'equipment', 'equipmentname', 'apparatus',
  'apparatusname', 'chemical', 'chemicalname', 'particulars',
];
const COMMON_ALIASES: Partial<Record<Field, string[]>> = {
  name: NAME_ALIASES,
  supplier: ['supplier', 'vendor', 'source', 'obtainedfrom', 'purchasedfrom', 'store', 'shop'],
  dateIn: [
    'datein', 'date', 'datereceived', 'receiveddate', 'acquisitiondate', 'acquired',
    'dateacquired', 'purchasedate', 'datedelivered', 'deliverydate',
  ],
  description: ['description', 'desc', 'details'],
};

const ALIASES: Record<InventoryImportKind, Partial<Record<Field, string[]>>> = {
  EQUIPMENT: {
    ...COMMON_ALIASES,
    category: ['category', 'equipmentcategory', 'type', 'group', 'classification'],
    serialNumber: [
      'serial', 'serialnumber', 'serialno', 'sn', 'itemno', 'itemnumber',
      'unitcode', 'propertyno', 'propertynumber',
    ],
    quantity: ['quantity', 'qty', 'count', 'units', 'pieces', 'numberofunits'],
    condition: ['condition', 'itemcondition'],
  },
  APPARATUS: {
    ...COMMON_ALIASES,
    category: ['category', 'apparatuscategory', 'type', 'group', 'classification'],
    quantity: ['quantity', 'qty', 'count', 'openingcount', 'openingquantity', 'pieces', 'numberofpieces', 'units'],
    unitLabel: ['unit', 'unitlabel', 'uom', 'unitofmeasure', 'measure', 'label'],
    condition: ['condition', 'itemcondition'],
  },
  CHEMICAL: {
    ...COMMON_ALIASES,
    form: ['form', 'state', 'phase'],
    packageLabel: ['packagelabel', 'package', 'container', 'packaging', 'packagetype', 'packageunit'],
    // "Quantity" is commonly the amount in a chemistry sheet, while the number
    // of containers is usually "Packages"/"Count". The template spells both out.
    packageSize: [
      'packagesize', 'size', 'amount', 'amountperpackage', 'contentsize', 'volume',
      'weight', 'netcontent', 'netweight', 'quantity', 'qty',
    ],
    sizeUnit: ['unit', 'uom', 'unitofmeasure', 'measure'],
    packageCount: ['packagecount', 'packages', 'numberofpackages', 'containers', 'bottles', 'count'],
    casNumber: ['cas', 'casnumber', 'casno', 'casregistrynumber'],
    expirationDate: ['expiration', 'expirationdate', 'expiry', 'expirydate', 'bestbefore', 'validuntil'],
    location: ['location', 'storage', 'storagelocation', 'shelf', 'cabinet', 'room'],
    specification: ['specification', 'spec', 'grade', 'concentration', 'purity', 'formula'],
  },
};

const FIELD_ORDER: Field[] = [
  'name', 'category', 'serialNumber', 'quantity', 'unitLabel', 'form', 'packageLabel',
  'packageSize', 'sizeUnit', 'packageCount', 'casNumber', 'expirationDate', 'location',
  'specification', 'supplier', 'dateIn', 'condition', 'description',
];

const TEMPLATE_SHEETS: Record<InventoryImportKind, string> = {
  EQUIPMENT: 'Equipment',
  APPARATUS: 'Apparatus',
  CHEMICAL: 'Chemicals',
};

const TEMPLATE_HEADERS: Record<InventoryImportKind, string[]> = {
  EQUIPMENT: ['Name', 'Category', 'Serial Number', 'Supplier', 'Date In', 'Condition', 'Description'],
  APPARATUS: ['Name', 'Category', 'Quantity', 'Unit Label', 'Supplier', 'Date In', 'Condition', 'Description'],
  CHEMICAL: [
    'Name', 'Form', 'Package Label', 'Package Size', 'Package Count', 'CAS No.',
    'Supplier', 'Date In', 'Expiration Date', 'Location', 'Specification',
  ],
};

const TEMPLATE_EXAMPLES: Record<InventoryImportKind, string[]> = {
  EQUIPMENT: ['Microscope', 'Microscopy', 'SN-001', 'Supplier name', '2026-01-15', 'GOOD', 'Binocular microscope'],
  APPARATUS: ['Beaker', 'Glassware', '12', 'pieces', 'Supplier name', '2026-01-15', 'GOOD', '250 mL'],
  CHEMICAL: [
    'Hydrochloric Acid', 'Liquid', 'Bottle', '500 mL', '2', '7647-01-0',
    'Supplier name', '2026-01-15', '2028-01-15', 'Cabinet A', '37%',
  ],
};

export function isImportKind(value: unknown): value is InventoryImportKind {
  return value === 'EQUIPMENT' || value === 'APPARATUS' || value === 'CHEMICAL';
}

function normalizeHeader(value: string): string {
  return value.replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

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
function parseDelimited(text: string): string[][] {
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

function mapHeaders(cells: string[], kind: InventoryImportKind) {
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

function findHeader(rows: RawRow[], kind: InventoryImportKind) {
  for (const row of rows.slice(0, HEADER_SCAN_ROWS)) {
    const map = mapHeaders(row.cells, kind);
    if (map.columns.name !== undefined) return { row, map };
  }
  return null;
}

function readWorksheetRows(worksheet: ExcelJS.Worksheet): RawRow[] {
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

function parseInteger(value: string): number | null {
  const clean = value.replace(/,/g, '').trim();
  if (!/^\d+$/.test(clean)) return null;
  const number = Number(clean);
  return Number.isSafeInteger(number) ? number : null;
}

function parseAmount(value: string): { value: number; unit?: string } | null {
  const clean = value.replace(/,/g, '').trim();
  const match = clean.match(/^(\d+(?:\.\d+)?|\.\d+)\s*([a-zA-Z]+)?$/);
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  return { value: number, unit: match[2]?.toLowerCase() };
}

function normaliseAmount(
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

function parseForm(value: string): ChemicalForm | undefined | null {
  const clean = normalizeKey(value);
  if (!clean) return undefined;
  if (['liquid', 'liquids', 'solution', 'fluid'].includes(clean)) return 'LIQUID';
  if (['powder', 'powders', 'solid', 'granule', 'granules'].includes(clean)) return 'POWDER';
  return null;
}

const CONDITION_ALIASES: Record<Condition, string[]> = {
  GOOD: [
    'good', 'ok', 'okay', 'fine', 'working', 'functional', 'serviceable', 'usable',
    'excellent', 'new', 'brand new', 'available', 'normal', 'in good condition',
  ],
  FAIR: [
    'fair', 'used', 'worn', 'needs repair', 'need repair', 'for repair', 'repair',
    'maintenance', 'needs maintenance', 'minor damage', 'slightly damaged',
  ],
  DAMAGED: [
    'damaged', 'damage', 'broken', 'defective', 'faulty', 'not working',
    'not functional', 'non functional', 'out of order', 'unserviceable',
    'unusable', 'cracked', 'destroyed', 'poor',
  ],
  MISSING: ['missing', 'lost', 'not found', 'absent', 'gone'],
};

// Cells often carry a phrase ("Damaged - cracked", "in good condition") rather
// than one word. Exact aliases win first, then these roots catch the rest.
const CONDITION_ROOTS: [Condition, string[]][] = [
  ['MISSING', ['missing', 'lost', 'not found', 'absent', 'gone']],
  ['DAMAGED', [
    'damage', 'broken', 'defect', 'fault', 'not working', 'non functional',
    'nonfunctional', 'out of order', 'unserviceable', 'unusable', 'not usable',
    'cracked', 'destroyed',
  ]],
  ['FAIR', ['repair', 'maintenance', 'worn', 'fair', 'used']],
  ['GOOD', ['good', 'working', 'functional', 'serviceable', 'usable', 'excellent', 'new', 'normal']],
];

function parseCondition(value: string): Condition | undefined | null {
  const clean = normalizeKey(value).replace(/[.]/g, '');
  if (!clean) return undefined;
  for (const [condition, aliases] of Object.entries(CONDITION_ALIASES)) {
    if (aliases.includes(clean)) return condition as Condition;
  }
  for (const [condition, roots] of CONDITION_ROOTS) {
    if (roots.some((root) => clean.includes(root))) return condition;
  }
  return null;
}

// Disposable is an apparatus catalog flag, not a stock condition. The template
// keeps one Condition column, so the word is accepted there and the opening
// count still enters usable stock.
const DISPOSABLE_ALIASES = [
  'disposable', 'single use', 'single-use', 'singleuse', 'one time use',
  'one-time use', 'throwaway', 'throw away',
];

function isDisposableCondition(value: string): boolean {
  const clean = normalizeKey(value).replace(/[.]/g, '');
  return DISPOSABLE_ALIASES.includes(clean);
}

function optionalText(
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

function buildCategoryIndex(categories: ImportCategory[]) {
  const byName = new Map<string, ImportCategory>();
  const byPrefix = new Map<string, ImportCategory>();
  for (const category of categories) {
    byName.set(normalizeKey(category.name), category);
    if (category.codePrefix) byPrefix.set(category.codePrefix.trim().toUpperCase(), category);
  }
  return { byName, byPrefix };
}

function resolveCategory(
  raw: string,
  index: ReturnType<typeof buildCategoryIndex>,
): ImportCategory | undefined {
  const clean = raw.trim();
  if (!clean) return undefined;
  return index.byName.get(normalizeKey(clean)) ?? index.byPrefix.get(clean.toUpperCase());
}

function quantityLabel(kind: InventoryImportKind, values: ParsedValues, raw: string): string {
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

function parseDataRows(
  rows: RawRow[],
  headerIndex: number,
  map: ReturnType<typeof mapHeaders>,
  kind: InventoryImportKind,
  categories: ImportCategory[],
): ParsedImportRow[] {
  const dataRows = rows.slice(headerIndex + 1).filter((row) => row.cells.some((cell) => cell !== ''));

  const categoryIndex = buildCategoryIndex(categories);
  const seenSerials = new Map<string, number>();

  return dataRows.map((row) => {
    const errors: string[] = [];
    const raw = (field: Field): string => {
      const index = map.columns[field];
      return index === undefined ? '' : (row.cells[index] ?? '').trim();
    };
    const values: ParsedValues = { name: raw('name') };

    if (values.name.length < 2 || values.name.length > 150) {
      errors.push('Name is required (2–150 characters).');
    }

    values.supplier = optionalText(raw('supplier'), 'Supplier', 200, errors);
    values.dateIn = optionalText(raw('dateIn'), 'Date In', 100, errors);
    values.description = optionalText(raw('description'), 'Description', 1000, errors);

    const conditionText = raw('condition');
    if (kind === 'APPARATUS' && isDisposableCondition(conditionText)) {
      values.disposable = true;
      values.condition = 'GOOD';
    } else {
      const condition = parseCondition(conditionText);
      if (condition === null) {
        errors.push(
          kind === 'APPARATUS'
            ? `Condition "${conditionText}" is not recognised. Use Good, Fair, Damaged, Missing or Disposable.`
            : `Condition "${conditionText}" is not recognised. Use Good, Fair, Damaged or Missing.`,
        );
      } else values.condition = condition;
    }

    const categoryText = raw('category');
    if (categoryText) {
      const category = resolveCategory(categoryText, categoryIndex);
      if (!category) {
        values.categoryName = categoryText;
        errors.push(`Category "${categoryText}" was not found. Add it under Apparatus categories first.`);
      } else {
        values.categoryId = category.categoryId;
        values.categoryName = category.name;
      }
    } else if (kind === 'APPARATUS') {
      errors.push('Category is required.');
    }

    if (kind === 'EQUIPMENT') {
      values.serialNumber = optionalText(raw('serialNumber'), 'Serial Number', 100, errors);
      const quantity = raw('quantity');
      if (quantity) {
        const parsed = parseInteger(quantity);
        if (parsed === null) errors.push('Quantity must be a whole number.');
        else if (parsed > 1) {
          errors.push('One row registers one equipment item. Add one row per unit/serial.');
        }
      }
      if (values.serialNumber) {
        const key = values.serialNumber.toLowerCase();
        const previous = seenSerials.get(key);
        if (previous !== undefined) {
          errors.push(`Serial number "${values.serialNumber}" also appears on row ${previous}.`);
        } else {
          seenSerials.set(key, row.rowNumber);
        }
      }
    }

    if (kind === 'APPARATUS') {
      let quantity = 1;
      const quantityText = raw('quantity');
      if (quantityText) {
        const parsed = parseInteger(quantityText);
        if (parsed === null) errors.push('Quantity must be a whole number.');
        else quantity = parsed;
      }
      if (quantity < 1) {
        errors.push('Quantity must be a whole number of at least 1.');
      }
      values.quantity = quantity;
      values.unitLabel = optionalText(raw('unitLabel'), 'Unit Label', 50, errors) ?? 'pieces';
    }

    if (kind === 'CHEMICAL') {
      const packageLabel = optionalText(raw('packageLabel'), 'Package Label', 40, errors);
      if (!packageLabel) errors.push('Package Label is required (for example Bottle or Pack).');
      values.packageLabel = packageLabel;

      let form = parseForm(raw('form'));
      if (form === null) {
        errors.push('Form must be Liquid or Powder.');
        form = undefined;
      }

      const amount = parseAmount(raw('packageSize'));
      if (!amount) {
        errors.push('Package Size is required and must be a number, for example 500 or 500 mL.');
      } else {
        const normalised = normaliseAmount(amount, raw('sizeUnit'));
        if (normalised.error) errors.push(normalised.error);
        if (!form && normalised.form) form = normalised.form;
        if (Math.abs(normalised.value * 1000 - Math.round(normalised.value * 1000)) > 1e-6) {
          errors.push('Package Size supports at most 3 decimal places.');
        }
        if (!Number.isSafeInteger(Math.round(normalised.value * 1000))) {
          errors.push('Package Size is too large.');
        }
        if (normalised.value <= 0) {
          errors.push('Package Size must be greater than 0.');
        }
        values.packageSize = normalised.value;
      }
      if (!form) errors.push('Form is required. Use Liquid or Powder.');
      values.form = form;

      let packageCount = 1;
      const countText = raw('packageCount');
      if (countText) {
        const parsed = parseInteger(countText);
        if (parsed === null) errors.push('Package Count must be a whole number.');
        else packageCount = parsed;
      }
      if (packageCount < 1) {
        errors.push('Package Count must be a whole number of at least 1.');
      }
      if (
        values.packageSize !== undefined
        && !Number.isSafeInteger(Math.round(values.packageSize * 1000) * packageCount)
      ) {
        errors.push('Package Count × Package Size is too large.');
      }
      values.packageCount = packageCount;

      values.casNumber = optionalText(raw('casNumber'), 'CAS No.', 100, errors);
      values.expirationDate = optionalText(raw('expirationDate'), 'Expiration Date', 100, errors);
      values.location = optionalText(raw('location'), 'Location', 120, errors);
      values.specification = optionalText(raw('specification'), 'Specification', 200, errors);
    }

    return {
      rowNumber: row.rowNumber,
      values,
      errors,
    };
  });
}

async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  // ExcelJS's typings declare their own ArrayBuffer-like Buffer; the runtime
  // accepts the Node Buffer from the request body.
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook;
}

function sheetRowsForHeader(worksheet: ExcelJS.Worksheet): RawRow[] {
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

  const parsedRows = parseDataRows(rows, rows.indexOf(header.row), header.map, kind, categories);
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

async function loadCategories(): Promise<ImportCategory[]> {
  const categories = await ApparatusCategoryRepository.list({ active: true });
  return categories.map((category) => ({
    categoryId: category.categoryId,
    name: category.name,
    codePrefix: category.codePrefix,
  }));
}

function errorMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  if (error instanceof Error && /duplicate key/i.test(error.message)) {
    return 'A code or serial number conflicts with an existing record.';
  }
  return 'This row could not be saved. Check its values and try again.';
}

export const InventoryImportService = {
  async preview(input: {
    kind: InventoryImportKind;
    fileName: string;
    data: string;
    sheetName?: string;
  }): Promise<ImportPreviewResult> {
    const buffer = Buffer.from(input.data, 'base64');
    const parsed = await parseInventoryFile(
      buffer,
      input.fileName,
      input.kind,
      await loadCategories(),
      input.sheetName,
    );
    return parsed.preview;
  },

  async commit(input: {
    kind: InventoryImportKind;
    fileName: string;
    data: string;
    sheetName?: string;
  }, actorId: string, workstation?: string): Promise<ImportCommitResult> {
    const buffer = Buffer.from(input.data, 'base64');
    const parsed = await parseInventoryFile(
      buffer,
      input.fileName,
      input.kind,
      await loadCategories(),
      input.sheetName,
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
              location: values.location,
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
  },

  async template(kind: InventoryImportKind): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet(TEMPLATE_SHEETS[kind]);
    worksheet.addRow(TEMPLATE_HEADERS[kind]);
    worksheet.getRow(1).font = { bold: true };
    worksheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE5E7EB' },
    };
    worksheet.getRow(1).alignment = { vertical: 'middle', wrapText: true };
    worksheet.views = [{ state: 'frozen', ySplit: 1 }];

    const widths: Record<InventoryImportKind, number[]> = {
      EQUIPMENT: [30, 22, 22, 24, 14, 14, 36],
      APPARATUS: [30, 22, 12, 16, 24, 14, 14, 36],
      CHEMICAL: [30, 14, 18, 16, 15, 18, 24, 14, 18, 20, 24],
    };
    widths[kind].forEach((width, index) => {
      worksheet.getColumn(index + 1).width = width;
    });

    const instructions = workbook.addWorksheet('Instructions');
    instructions.getColumn(1).width = 120;
    instructions.addRow(['How to use this file']);
    instructions.getRow(1).font = { bold: true, size: 14 };
    instructions.addRow([`1. Fill in the "${TEMPLATE_SHEETS[kind]}" sheet. Row 1 is the header; do not rename it.`]);
    instructions.addRow(['2. One row = one item. For equipment, add one row per physical unit/serial.']);
    instructions.addRow(['3. Every non-empty row below the header is imported.']);
    instructions.addRow(['4. Dates may be real Excel dates or text such as 2026-01-15.']);
    instructions.addRow([
      kind === 'APPARATUS'
        ? 'Condition accepts Good, Fair, Damaged, Missing or Disposable, plus words like OK, broken, needs repair or lost. Disposable marks single-use apparatus that cannot be borrowed.'
        : 'Condition accepts Good, Fair, Damaged or Missing, plus words like OK, broken, needs repair or lost.',
    ]);
    if (kind === 'APPARATUS') {
      instructions.addRow(['5. Category must match an existing apparatus category. Quantity is the opening count and is available immediately.']);
    } else if (kind === 'CHEMICAL') {
      instructions.addRow(['5. Form is Liquid or Powder. Package Size is mL for liquids or g for powders (500 mL, 1 L, 250 g and 1 kg are understood).']);
      instructions.addRow(['6. Package Count is the number of containers. It defaults to 1 when blank.']);
    } else {
      instructions.addRow(['5. Category is optional but must match an existing apparatus category when filled.']);
    }
    instructions.addRow([]);
    instructions.addRow(['Example (do not import this row):']);
    instructions.getRow(instructions.rowCount).font = { bold: true };
    instructions.addRow([TEMPLATE_EXAMPLES[kind].join(' | ')]);

    return Buffer.from(await workbook.xlsx.writeBuffer());
  },
};
