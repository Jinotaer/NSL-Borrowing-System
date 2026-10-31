import ExcelJS from 'exceljs';
import type { SemesterView } from '../services/SemesterService';
import {
  MONTH_FULL_NAMES,
  MONTH_SHORT_NAMES,
  semesterLine,
  writeSheetHeader,
  writeSignature,
  writeTableHeader,
} from './excelShared';

export function buildMonthlyWorksheet(
  wb: ExcelJS.Workbook,
  options: {
    data: any;
    stock: any | null;
    kind: 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL' | 'ALL';
    semester: SemesterView | null;
    includeEndOfSem?: boolean;
    preparedBy?: string;
    reviewedBy?: string;
  },
) {
  const isApparatus = options.kind === 'APPARATUS';
  const isChemical = options.kind === 'CHEMICAL';
  // Staff can print the closing-balance column blank when they only need usage counts.
  const includeEndOfSem = isApparatus && options.includeEndOfSem !== false;
  const columnCount = isApparatus ? 11 : 9;
  const remarksColumn = columnCount;
  const monthName = options.data.month ? MONTH_FULL_NAMES[options.data.month - 1] : '';
  const sheetTitle = options.data.month
    ? `Usage Frequency - ${MONTH_SHORT_NAMES[options.data.month - 1]}`
    : `Usage Frequency - ${options.data.year}`;
  const ws = wb.addWorksheet(sheetTitle, {
    properties: { defaultRowHeight: 20 },
    pageSetup: {
      paperSize: 9,
      orientation: isApparatus ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  ws.columns = isApparatus
    ? [
        { width: 16 },
        { width: 38 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 18 },
        { width: 13 },
        { width: 13 },
        { width: 24 },
      ]
    : [
        { width: 16 },
        { width: 42 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 18 },
        { width: 24 },
      ];

  const semester = options.semester ?? options.data.semester ?? null;
  const asOf = isApparatus && options.stock?.asOf
    ? new Date(options.stock.asOf)
    : undefined;
  const periodName = monthName
    ? `${monthName} ${options.data.year}`
    : `Full Year ${options.data.year}`;

  writeSheetHeader(wb, ws, {
    columnCount,
    title: isChemical ? 'Chemical Usage Frequency Record' : 'Laboratory Usage Frequency Record',
    subtitle: `${monthName ? 'Month' : 'Period'}: ${periodName}`,
    detailLine: isApparatus && semester ? semesterLine(semester, asOf) : undefined,
  });

  const headers = isApparatus
    ? [
        'Unit Code',
        'Item Descripton',
        'Week 1',
        'Week 2',
        'Week 3',
        'Week 4',
        'Week 5',
        'Total Monthly Usage',
        'Start of Sem',
        'End of Sem',
        'Remarks',
      ]
    : [
        'Unit Code',
        'Item Descripton',
        'Week 1',
        'Week 2',
        'Week 3',
        'Week 4',
        'Week 5',
        'Total Monthly Usage',
        'Remarks',
      ];
  writeTableHeader(ws, headers, remarksColumn);

  const stockByItem = new Map<string, any>(
    (options.stock?.items ?? []).map((item: any) => [item.itemId, item] as [string, any]),
  );

  const rows: any[] = [];
  for (const item of options.data.items ?? []) {
    if (isApparatus) {
      rows.push({
        itemId: item.itemId,
        code: item.code,
        name: item.name,
        category: item.category ?? '',
        weeklyCounts: item.weeklyCounts ?? [0, 0, 0, 0, 0],
        timesBorrowed: item.timesBorrowed ?? 0,
      });
      continue;
    }
    if (isChemical) {
      // The unit lives in the description so the nine-column layout stays
      // identical to the equipment sheet.
      rows.push({
        itemId: item.itemId,
        code: item.code,
        name: `${item.name} (${item.unit === 'ML' ? 'mL' : 'g'})`,
        weeklyCounts: item.weeklyCounts ?? [0, 0, 0, 0, 0],
        timesBorrowed: item.timesBorrowed ?? 0,
      });
      continue;
    }
    const units = item.units ?? [];
    if (!units.length) {
      rows.push({
        itemId: item.itemId,
        code: item.code,
        name: item.name,
        weeklyCounts: item.weeklyCounts ?? [0, 0, 0, 0, 0],
        timesBorrowed: item.timesBorrowed ?? 0,
      });
      continue;
    }
    for (const unit of units) {
      rows.push({
        itemId: item.itemId,
        code: unit.code,
        name: item.name,
        weeklyCounts: unit.weeklyCounts ?? [0, 0, 0, 0, 0],
        timesBorrowed: unit.timesBorrowed ?? 0,
      });
    }
  }

  // For apparatus, group rows by category with bold header rows.
  // Sort by category (alphabetical), then by code within each category.
  if (isApparatus && rows.length > 0) {
    rows.sort((a, b) =>
      (a.category || '').localeCompare(b.category || '') || a.code.localeCompare(b.code),
    );
  }

  let currentRowIdx = 9;
  let lastCategory: string | null = null;
  for (const item of rows) {
    // Insert a category header row before the first item in each category group.
    if (isApparatus && item.category && item.category !== lastCategory) {
      lastCategory = item.category;
      const catRow = ws.getRow(currentRowIdx);
      catRow.getCell(1).value = item.category.toUpperCase();
      catRow.getCell(1).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } };
      catRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
      // Fill the week number placeholders in the category header so it mirrors
      // the reference layout (1, 2, 3, 4, 5 under Week 1–5).
      for (let i = 0; i < 5; i++) {
        catRow.getCell(3 + i).value = i + 1;
        catRow.getCell(3 + i).alignment = { horizontal: 'center' };
        catRow.getCell(3 + i).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } };
      }
      if (isApparatus) {
        catRow.getCell(9).value = 'Actual Quantity';
        catRow.getCell(9).alignment = { horizontal: 'center' };
        catRow.getCell(9).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };
        catRow.getCell(10).value = 'Actual Quantity';
        catRow.getCell(10).alignment = { horizontal: 'center' };
        catRow.getCell(10).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };
      }
      for (let c = 1; c <= columnCount; c++) {
        catRow.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FF333333' } },
          left: { style: 'thin', color: { argb: 'FF333333' } },
          bottom: { style: 'thin', color: { argb: 'FF333333' } },
          right: { style: 'thin', color: { argb: 'FF333333' } },
        };
      }
      currentRowIdx++;
    }

    const stockRow = stockByItem.get(item.itemId);
    const dataRow = ws.getRow(currentRowIdx);
    const weeklyCounts = Array.isArray(item.weeklyCounts) ? item.weeklyCounts : [];

    dataRow.getCell(1).value = item.code;
    dataRow.getCell(2).value = item.name;

    let total = 0;
    for (let i = 0; i < 5; i++) {
      const value = Number(weeklyCounts[i] ?? 0);
      total += value;
      dataRow.getCell(3 + i).value = value;
      dataRow.getCell(3 + i).alignment = { horizontal: 'center' };
    }
    dataRow.getCell(8).value = {
      formula: `SUM(C${currentRowIdx}:G${currentRowIdx})`,
      result: total,
      date1904: false,
    };
    dataRow.getCell(8).alignment = { horizontal: 'center' };

    if (isApparatus) {
      dataRow.getCell(9).value = Number(stockRow?.startBookQuantity ?? 0);
      dataRow.getCell(9).alignment = { horizontal: 'center' };
      if (includeEndOfSem) {
        dataRow.getCell(10).value = Number(stockRow?.endOfSem ?? 0);
      }
      dataRow.getCell(10).alignment = { horizontal: 'center' };
    }

    const remarks = dataRow.getCell(remarksColumn);
    remarks.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    for (let c = 1; c <= columnCount; c++) {
      dataRow.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FF333333' } },
        left: { style: 'thin', color: { argb: 'FF333333' } },
        bottom: { style: 'thin', color: { argb: 'FF333333' } },
        right: { style: 'thin', color: { argb: 'FF333333' } },
      };
    }
    dataRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    dataRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    currentRowIdx++;
  }

  writeSignature(ws, {
    columnCount,
    variant: isApparatus ? 'APPARATUS' : 'EQUIPMENT',
    preparedBy: options.preparedBy,
    reviewedBy: options.reviewedBy,
    startRow: currentRowIdx,
  });
  return ws;
}
