import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import type { SemesterView } from '../services/SemesterService';

export const MONTH_FULL_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

interface WorkbookImages {
  leftId?: number;
  rightId?: number;
}
const workbookImages = new WeakMap<ExcelJS.Workbook, WorkbookImages>();

function imageIds(wb: ExcelJS.Workbook): WorkbookImages {
  const cached = workbookImages.get(wb);
  if (cached) return cached;

  const ids: WorkbookImages = {};
  const buksuSealPath = path.join(__dirname, '../assets/buksu_seal.png');
  const nslDeptSealPath = path.join(__dirname, '../assets/nsl_dept_seal.png');
  const defaultLogoPath = path.join(__dirname, '../assets/logo.png');
  const leftPath = fs.existsSync(buksuSealPath)
    ? buksuSealPath
    : fs.existsSync(defaultLogoPath)
      ? defaultLogoPath
      : null;

  if (leftPath) {
    try {
      ids.leftId = wb.addImage({ buffer: fs.readFileSync(leftPath) as any, extension: 'png' });
    } catch {
      // A missing or unreadable seal must not fail the report.
    }
  }
  if (fs.existsSync(nslDeptSealPath)) {
    try {
      ids.rightId = wb.addImage({
        buffer: fs.readFileSync(nslDeptSealPath) as any,
        extension: 'png',
      });
    } catch {
      // Same fallback: the table is still usable without the emblem.
    }
  }

  workbookImages.set(wb, ids);
  return ids;
}

/** 1 -> A, 27 -> AA. Summary sheets can grow past Z with 12 months. */
export function columnLetter(index: number): string {
  let value = index;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function displayDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function semesterLine(semester: SemesterView, asOf?: Date, includeLabel = true): string {
  const parts: string[] = [];
  if (includeLabel) parts.push(`Semester: ${semester.label}`);
  parts.push(`Start of Semester: ${displayDate(semester.startDate)}`);
  parts.push(`End of Semester: ${displayDate(semester.endDate)}`);
  if (asOf) parts.push(`As of: ${displayDate(asOf)}`);
  return parts.join('     |     ');
}

export function writeSheetHeader(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  options: {
    columnCount: number;
    title: string;
    subtitle: string;
    detailLine?: string;
  },
) {
  const lastColumn = columnLetter(options.columnCount);

  ws.mergeCells(`A1:${lastColumn}1`);
  const row1 = ws.getCell('A1');
  row1.value = 'BUKIDNON STATE UNIVERSITY';
  row1.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF000000' } };
  row1.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(`A2:${lastColumn}2`);
  const row2 = ws.getCell('A2');
  row2.value = 'Malaybalay City, Bukidnon 8700';
  row2.font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } };
  row2.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(`A3:${lastColumn}3`);
  const row3 = ws.getCell('A3');
  row3.value = 'Tel (088) 813-5661 to 5663; Telefax (088) 813-2717, www.buksu.edu.ph';
  row3.font = { name: 'Arial', size: 9, color: { argb: 'FF000000' } };
  row3.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getRow(4).height = 10;

  ws.mergeCells(`A5:${lastColumn}5`);
  const row5 = ws.getCell('A5');
  row5.value = options.title;
  row5.font = { name: 'Times New Roman', size: 16, bold: true, color: { argb: 'FF000000' } };
  row5.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(5).height = 24;

  ws.mergeCells(`A6:${lastColumn}6`);
  const row6 = ws.getCell('A6');
  row6.value = options.subtitle;
  row6.font = {
    name: 'Times New Roman',
    size: 12,
    bold: true,
    underline: true,
    color: { argb: 'FF000000' },
  };
  row6.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(6).height = 20;

  if (options.detailLine) {
    ws.mergeCells(`A7:${lastColumn}7`);
    const row7 = ws.getCell('A7');
    row7.value = options.detailLine;
    row7.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
    row7.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(7).height = 18;
  } else {
    ws.getRow(7).height = 10;
  }

  const ids = imageIds(wb);
  if (ids.leftId !== undefined) {
    ws.addImage(ids.leftId, {
      tl: { col: 0.15, row: 0.15 },
      ext: { width: 75, height: 75 },
    });
  }
  if (ids.rightId !== undefined) {
    // The last column is the wide Remarks column, so offset into it to centre
    // the seal instead of leaving it hugging the left edge of the cell.
    ws.addImage(ids.rightId, {
      tl: { col: options.columnCount - 0.45, row: 0.15 },
      ext: { width: 75, height: 75 },
    });
  }
}

export function writeTableHeader(ws: ExcelJS.Worksheet, headers: string[], remarksColumn: number) {
  const headerRow = ws.getRow(8);
  headerRow.height = 28;
  headerRow.values = headers;

  for (let c = 1; c <= headers.length; c++) {
    const cell = headerRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: c === 1 || c === 2 || c === remarksColumn ? 'left' : 'center',
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF333333' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF333333' } },
    };
  }
}

export function writeSignature(
  ws: ExcelJS.Worksheet,
  options: {
    columnCount: number;
    variant: 'APPARATUS' | 'EQUIPMENT';
    preparedBy?: string;
    reviewedBy?: string;
    startRow: number;
  },
) {
  const { columnCount, variant, preparedBy, reviewedBy, startRow } = options;
  ws.getRow(startRow).height = 12;
  const signRowIdx = startRow + 1;
  const signRow = ws.getRow(signRowIdx);
  signRow.height = 30;

  const firstLineEnd = variant === 'APPARATUS' ? 5 : 4;
  const secondLabelStart = variant === 'APPARATUS' ? 6 : 5;
  const secondLabelEnd = variant === 'APPARATUS' ? 7 : 6;
  const secondLineStart = variant === 'APPARATUS' ? 8 : 7;

  ws.mergeCells(`B${signRowIdx}:${columnLetter(firstLineEnd)}${signRowIdx}`);
  ws.mergeCells(
    `${columnLetter(secondLabelStart)}${signRowIdx}:${columnLetter(secondLabelEnd)}${signRowIdx}`,
  );
  ws.mergeCells(
    `${columnLetter(secondLineStart)}${signRowIdx}:${columnLetter(columnCount)}${signRowIdx}`,
  );

  const labelFont = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  const valueFont = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  const underline = { bottom: { style: 'thin' as const, color: { argb: 'FF000000' } } };

  const preparedLabel = signRow.getCell(1);
  preparedLabel.value = 'Prepared by:';
  preparedLabel.font = labelFont;
  preparedLabel.alignment = { vertical: 'middle', horizontal: 'right' };

  const preparedValue = signRow.getCell(2);
  preparedValue.value = preparedBy || '';
  preparedValue.font = valueFont;
  preparedValue.alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = 2; c <= firstLineEnd; c++) signRow.getCell(c).border = underline;

  const reviewedLabel = signRow.getCell(secondLabelStart);
  reviewedLabel.value = 'Reviewed by:';
  reviewedLabel.font = labelFont;
  reviewedLabel.alignment = { vertical: 'middle', horizontal: 'right' };

  const reviewedValue = signRow.getCell(secondLineStart);
  reviewedValue.value = reviewedBy || '';
  reviewedValue.font = valueFont;
  reviewedValue.alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = secondLineStart; c <= columnCount; c++) signRow.getCell(c).border = underline;
}
