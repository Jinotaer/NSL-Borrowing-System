import path from 'path';
import { ChemicalModel } from '../models/Chemical';
import { ApparatusModel } from '../models/Apparatus';
import { EquipmentModel } from '../models/Equipment';
import { groupStatus, totalQuantity } from '../models/apparatusGroup';
import { PdfPage, PdfWriter, wrapText } from './pdfWriter';

/**
 * Official BukSU Natural Science Department inventory forms:
 * NSD-F-03L (chemicals), NSD-F-04L (apparatus), NSD-F-05L (equipment).
 * The layout and fallback wording follow the paper templates.
 */

export type InventoryKind = 'CHEMICAL' | 'APPARATUS' | 'EQUIPMENT';

interface Column {
  header: string;
  width: number;
  align: 'left' | 'center';
}

interface FormMeta {
  code: string;
  issueDate: string;
  title: string;
  columns: Column[];
}

interface Section {
  category?: string;
  rows: string[][];
}

const PAGE_MARGIN = 36;
const TABLE_WIDTH = 595.28 - PAGE_MARGIN * 2;
const BODY_SIZE = 7.5;
const BODY_LINE = 8.6;
const HEADER_SIZE = 7.5;
const HEADER_GRAY: [number, number, number] = [0.898, 0.906, 0.922];
const BOTTOM_LIMIT = 841.89 - 64;

const FORMS: Record<InventoryKind, FormMeta> = {
  CHEMICAL: {
    code: 'NSD-F-03L',
    issueDate: 'June 13, 2018',
    title: 'Inventory of Laboratory Chemicals',
    columns: [
      { header: 'NO.', width: 26, align: 'center' },
      { header: 'CHEMICAL NAME', width: 118, align: 'left' },
      { header: 'CAS NO.', width: 62, align: 'center' },
      { header: 'QUANTITY / UNIT', width: 80, align: 'center' },
      { header: 'SUPPLIER', width: 85, align: 'left' },
      { header: 'DATE IN', width: 64, align: 'center' },
      { header: 'EXPIRATION DATE', width: 88.28, align: 'center' },
    ],
  },
  APPARATUS: {
    code: 'NSD-F-04L',
    issueDate: 'June 13, 2018',
    title: 'Inventory of Laboratory Apparatus Form',
    columns: [
      { header: 'NO.', width: 26, align: 'center' },
      { header: 'APPARATUS NAME', width: 148, align: 'left' },
      { header: 'QUANTITY', width: 70, align: 'center' },
      { header: 'SUPPLIER', width: 120, align: 'left' },
      { header: 'DATE IN', width: 78, align: 'center' },
      { header: 'STATUS', width: 81.28, align: 'center' },
    ],
  },
  EQUIPMENT: {
    code: 'NSD-F-05L',
    issueDate: 'July 23, 2019',
    title: 'Inventory of Science Laboratory Equipment Form',
    columns: [
      { header: 'EQUIPMENT NAME', width: 156, align: 'left' },
      { header: 'QUANTITY / UNIT', width: 85, align: 'center' },
      { header: 'SUPPLIER', width: 110, align: 'left' },
      { header: 'DATE IN', width: 78, align: 'center' },
      { header: 'STATUS', width: 94.28, align: 'center' },
    ],
  },
};

export function isInventoryKind(value: string): value is InventoryKind {
  return value === 'CHEMICAL' || value === 'APPARATUS' || value === 'EQUIPMENT';
}

/** Trim trailing zeros so 15.000 reads as 15 and 2.500 reads as 2.5. */
export function formatAmount(value: number): string {
  const rounded = Math.round(Number(value) * 1000) / 1000;
  if (!Number.isFinite(rounded)) return '0';
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

/** One bottle, two bottles; one box, five boxes. Custom labels are pluralised too. */
export function pluralizeLabel(label: string, count: number): string {
  const value = label.trim() || 'bottle';
  if (count === 1) return unitLabelFor(value, 1);
  if (/\d/.test(value) || /^(ml|g|l|kg)$/i.test(value)) return value;
  if (/[^aeiou]y$/i.test(value)) return `${value.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(value)) return `${value}es`;
  return `${value}s`;
}

function unitLabelFor(label: string, count: number): string {
  const value = label.trim() || 'pieces';
  if (count !== 1) return value;
  const lower = value.toLowerCase();
  if (lower === 'pieces') return 'piece';
  if (lower === 'boxes') return 'box';
  if (lower.endsWith('s') && !lower.endsWith('ss')) return value.slice(0, -1);
  return value;
}

/** The chemical row follows the form's examples: package count when whole. */
export function chemicalQuantityText(chemical: {
  unit: string;
  remainingMilli: number;
  packageSizeMilli: number;
  packageLabel?: string;
}): string {
  const unit = chemical.unit === 'ML' ? 'mL' : 'g';
  const packages =
    chemical.packageSizeMilli > 0 ? chemical.remainingMilli / chemical.packageSizeMilli : 0;
  if (packages >= 1) {
    return `${formatAmount(packages)} ${pluralizeLabel(chemical.packageLabel || 'bottle', packages)}`;
  }
  return `${formatAmount(chemical.remainingMilli / 1000)} ${unit}`;
}

export function apparatusStatusLabel(status: string): string {
  switch (status) {
    case 'DAMAGED':
      return 'Damaged';
    case 'MAINTENANCE':
      return 'For repair';
    case 'LOST':
      return 'Missing';
    case 'RETIRED':
      return 'Retired';
    case 'PENDING_VERIFICATION':
      return 'For verification';
    case 'EMPTY':
      return 'Not available';
    case 'DISPOSABLE':
      return 'Disposable';
    default:
      return 'Serviceable';
  }
}

export function equipmentStatusLabel(statuses: string[]): string {
  if (statuses.length === 0) return 'Not available';
  if (statuses.includes('DAMAGED')) return 'Damaged';
  if (statuses.includes('MAINTENANCE')) return 'For repair';
  if (statuses.includes('LOST')) return 'Missing';
  if (statuses.includes('RETIRED')) return 'Retired';
  return 'Serviceable';
}

function groupedSections(
  docs: any[],
  buildRow: (doc: any, index: number) => string[],
): Section[] {
  const groups = new Map<string, string[][]>();
  let index = 1;
  for (const doc of docs) {
    const category = String(doc.category ?? '').trim().toUpperCase() || 'UNCATEGORIZED';
    const rows = groups.get(category) ?? [];
    rows.push(buildRow(doc, index));
    groups.set(category, rows);
    index += 1;
  }
  return [...groups.keys()]
    .sort((a, b) => {
      if (a === 'UNCATEGORIZED') return 1;
      if (b === 'UNCATEGORIZED') return -1;
      return a.localeCompare(b);
    })
    .map((category) => ({ category, rows: groups.get(category)! }));
}

async function loadSections(kind: InventoryKind): Promise<Section[]> {
  if (kind === 'CHEMICAL') {
    const chemicals = await ChemicalModel.find({ active: true }).sort({ name: 1 }).lean();
    const rows = (chemicals as any[]).map((chemical, index) => [
      String(index + 1),
      chemical.name,
      chemical.casNumber?.trim() || '-',
      chemicalQuantityText(chemical),
      chemical.supplier?.trim() || 'Not available',
      chemical.dateIn?.trim() || 'Not available',
      chemical.expirationDate?.trim() || 'No mention of expiry date',
    ]);
    return [{ rows }];
  }

  if (kind === 'APPARATUS') {
    const apparatus = await ApparatusModel.find({}).sort({ category: 1, name: 1 }).lean();
    return groupedSections(apparatus as any[], (doc, index) => {
      const quantities = doc.group?.quantities ?? {};
      const quantity = totalQuantity(quantities);
      const unitLabel = unitLabelFor(doc.unitLabel || 'pieces', quantity);
      return [
        String(index),
        doc.name,
        `${formatAmount(quantity)} ${unitLabel}`,
        doc.supplier?.trim() || 'Old supplies/stocks',
        doc.dateIn?.trim() || 'Not available',
        apparatusStatusLabel(groupStatus(quantities, doc.disposable)),
      ];
    });
  }

  const equipment = await EquipmentModel.find({ active: true }).sort({ category: 1, name: 1 }).lean();
  return groupedSections(
    (equipment as any[]).filter((doc) => (doc.units ?? []).length > 0),
    (doc) => {
      const units = doc.units ?? [];
      return [
        doc.name,
        `${formatAmount(units.length)} ${units.length === 1 ? 'unit' : 'units'}`,
        doc.supplier?.trim() || 'Old supplies/stocks',
        doc.dateIn?.trim() || 'Not available',
        equipmentStatusLabel(units.map((unit: any) => unit.status)),
      ];
    },
  );
}

function wrapHeaderHeight(columns: Column[]): number {
  const lines = Math.max(
    ...columns.map((column) => wrapText(column.header, column.width - 6, 'bold', HEADER_SIZE).length),
  );
  return Math.max(24, lines * (HEADER_SIZE + 1.2) + 10);
}

function drawTableHeader(page: PdfPage, top: number, columns: Column[]): number {
  const height = wrapHeaderHeight(columns);
  let x = PAGE_MARGIN;
  for (const column of columns) {
    page.rect(x, top, column.width, height, { fill: HEADER_GRAY });
    const lines = wrapText(column.header, column.width - 6, 'bold', HEADER_SIZE);
    const start = top + (height - lines.length * (HEADER_SIZE + 1.2)) / 2 + HEADER_SIZE * 0.85;
    lines.forEach((line, index) => {
      page.text(x + column.width / 2, start + index * (HEADER_SIZE + 1.2), line, {
        font: 'bold',
        size: HEADER_SIZE,
        align: 'center',
      });
    });
    x += column.width;
  }
  return height;
}

function rowHeight(row: string[], columns: Column[]): number {
  const lines = Math.max(
    ...row.map((cell, index) =>
      wrapText(cell, columns[index].width - 6, 'regular', BODY_SIZE).length,
    ),
  );
  return Math.max(15, lines * BODY_LINE + 7);
}

function drawRow(page: PdfPage, top: number, row: string[], columns: Column[], height: number) {
  let x = PAGE_MARGIN;
  row.forEach((cell, index) => {
    const column = columns[index];
    page.rect(x, top, column.width, height);
    const lines = wrapText(cell, column.width - 6, 'regular', BODY_SIZE);
    const start = top + (height - lines.length * BODY_LINE) / 2 + BODY_SIZE * 0.85;
    lines.forEach((line, lineIndex) => {
      page.text(
        column.align === 'center' ? x + column.width / 2 : x + 3,
        start + lineIndex * BODY_LINE,
        line,
        { size: BODY_SIZE, align: column.align },
      );
    });
    x += column.width;
  });
}

function drawCategoryRow(page: PdfPage, top: number, category: string) {
  const height = 15;
  page.rect(PAGE_MARGIN, top, TABLE_WIDTH, height, { fill: HEADER_GRAY });
  page.text(PAGE_MARGIN + 4, top + 10.8, category, { font: 'bold', size: BODY_SIZE });
  return height;
}

function drawLetterhead(page: PdfPage, meta: FormMeta, roomNo: string, inspectionDate: string) {
  const center = page.width / 2;
  page.text(center, 52, 'BUKIDNON STATE UNIVERSITY', { font: 'serifBold', size: 13, align: 'center' });
  page.text(center, 64, 'Malaybalay City, Bukidnon 8700', { font: 'serif', size: 8.5, align: 'center' });
  page.text(
    center,
    73,
    'Tel (088) 813-5661 to 5663; Telefax (088) 813-2717, www.buksu.edu.ph',
    { font: 'serif', size: 7.2, align: 'center' },
  );
  page.text(center, 92, 'COLLEGE OF ARTS AND SCIENCES', { font: 'serifBold', size: 9.5, align: 'center' });
  page.text(center, 103, 'NATURAL SCIENCE DEPARTMENT', { font: 'serifBold', size: 9.5, align: 'center' });

  const titleWidth = page.text(center, 124, meta.title, {
    font: 'serifItalic',
    size: 11,
    align: 'center',
  });
  page.line(center - titleWidth / 2, 127, center + titleWidth / 2, 127, 0.6);

  page.text(PAGE_MARGIN, 148, `ROOM NO.: ${roomNo}`, { font: 'bold', size: 9 });
  page.text(page.width - PAGE_MARGIN, 148, `INSPECTION DATE: ${inspectionDate}`, {
    font: 'bold',
    size: 9,
    align: 'right',
  });
  return 160;
}

function drawFooter(page: PdfPage, meta: FormMeta, pageNumber: number, totalPages: number) {
  const footerLine = page.height - 52;
  page.line(PAGE_MARGIN, footerLine, page.width - PAGE_MARGIN, footerLine, 0.5);
  page.text(
    PAGE_MARGIN,
    footerLine + 14,
    `Document Code: ${meta.code}    Revision No.: 00    Issue No.01    Issue Date: ${meta.issueDate}`,
    { size: 7 },
  );
  page.text(page.width - PAGE_MARGIN, footerLine + 14, `Page ${pageNumber} of ${totalPages}`, {
    size: 7,
    align: 'right',
  });
}

function drawSignatureBlock(
  page: PdfPage,
  top: number,
  preparedBy?: string,
  preparedPosition?: string,
  approvedBy?: string,
): number {
  const yLabel = top + 18;
  const colWidth = 190;
  const leftX = PAGE_MARGIN;
  const rightX = page.width - PAGE_MARGIN - colWidth;
  const lineY = yLabel + 30;
  const nameY = lineY - 4;
  const subY = lineY + 10;

  page.text(leftX, yLabel, 'Prepared by:', { font: 'bold', size: 8 });
  page.text(rightX, yLabel, 'Approved by:', { font: 'bold', size: 8 });

  // Underline for prepared by
  page.line(leftX, lineY, leftX + colWidth, lineY, 0.6);
  if (preparedBy) {
    page.text(leftX + colWidth / 2, nameY, preparedBy, { font: 'bold', size: 8.5, align: 'center' });
  }
  page.text(leftX + colWidth / 2, subY, preparedPosition || '(Signature over Printed Name)', {
    font: 'serifItalic',
    size: 7,
    align: 'center',
  });

  // Underline for approved by
  page.line(rightX, lineY, rightX + colWidth, lineY, 0.6);
  if (approvedBy) {
    page.text(rightX + colWidth / 2, nameY, approvedBy, { font: 'bold', size: 8.5, align: 'center' });
  }
  page.text(rightX + colWidth / 2, subY, 'Lab-in-charge', { font: 'serifItalic', size: 7, align: 'center' });

  return 55;
}

export function formatInspectionDate(value?: string): { display: string; iso: string } {
  const raw = value?.trim();
  const parsed = raw ? parseDate(raw) : new Date();
  if (!raw || Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return { display: raw || longDate(now), iso: isoDate(now) };
  }
  return { display: longDate(parsed), iso: isoDate(parsed) };
}

function parseDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(value);
}

function longDate(date: Date): string {
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

export async function generateInventoryPdf(options: {
  kind: InventoryKind;
  roomNo?: string;
  inspectionDate?: string;
  preparedBy?: string;
  preparedPosition?: string;
  approvedBy?: string;
}): Promise<{ buffer: Buffer; filename: string }> {
  const meta = FORMS[options.kind];
  const sections = await loadSections(options.kind);
  const roomNo = options.roomNo?.trim() || 'B-2-10 (Stockroom)';
  const inspection = formatInspectionDate(options.inspectionDate);

  const writer = new PdfWriter();
  const leftSeal = writer.addImageFile(path.join(__dirname, '../assets/buksu_seal.png'));
  const rightSeal = writer.addImageFile(path.join(__dirname, '../assets/nsl_dept_seal.png'));

  const openPage = (first: boolean): { page: PdfPage; top: number } => {
    const page = writer.addPage();

    if (first) {
      if (leftSeal) page.image(leftSeal, PAGE_MARGIN, 36, 56, 56);
      if (rightSeal) page.image(rightSeal, page.width - PAGE_MARGIN - 50, 38, 50, 50);
      const top = drawLetterhead(page, meta, roomNo, inspection.display);
      return { page, top: top + drawTableHeader(page, top, meta.columns) };
    }

    page.text(page.width / 2, 40, `${meta.title} (continued)`, {
      font: 'serifBold',
      size: 10.5,
      align: 'center',
    });
    return { page, top: 50 + drawTableHeader(page, 50, meta.columns) };
  };

  let { page, top } = openPage(true);
  let rendered = 0;

  for (const section of sections) {
    if (section.rows.length === 0) continue;

    if (section.category) {
      const firstHeight = rowHeight(section.rows[0], meta.columns);
      if (top + 15 + firstHeight > BOTTOM_LIMIT) {
        ({ page, top } = openPage(false));
      }
      top += drawCategoryRow(page, top, section.category);
    }

    for (const row of section.rows) {
      const height = rowHeight(row, meta.columns);
      if (top + height > BOTTOM_LIMIT) {
        ({ page, top } = openPage(false));
        if (section.category) {
          top += drawCategoryRow(page, top, `${section.category} (continued)`);
        }
      }
      drawRow(page, top, row, meta.columns, height);
      top += height;
      rendered += 1;
    }
  }

  if (rendered === 0) {
    const height = 18;
    page.rect(PAGE_MARGIN, top, TABLE_WIDTH, height);
    page.text(page.width / 2, top + 12, 'No items recorded.', {
      size: BODY_SIZE,
      align: 'center',
    });
    top += height;
  }

  if (top + 60 > BOTTOM_LIMIT) {
    ({ page, top } = openPage(false));
  }
  drawSignatureBlock(page, top, options.preparedBy, options.preparedPosition, options.approvedBy);

  const totalPages = writer.pages.length;
  writer.pages.forEach((entry, index) => drawFooter(entry, meta, index + 1, totalPages));

  return {
    buffer: writer.build(),
    filename: `${meta.code}-${inspection.iso}.pdf`,
  };
}
