import ExcelJS from 'exceljs';
import type { SemesterView } from '../services/SemesterService';
import { monthShortLabel, type SemesterMonth } from '../utils/semester';
import {
  columnLetter,
  semesterLine,
  writeSheetHeader,
  writeSignature,
  writeTableHeader,
} from './excelShared';

export function buildSemesterSummaryWorksheet(
  wb: ExcelJS.Workbook,
  options: {
    semester: SemesterView;
    stock: any;
    months: SemesterMonth[];
    monthlyData: any[];
    includeEndOfSem?: boolean;
    preparedBy?: string;
    reviewedBy?: string;
  },
) {
  // The closing-balance column stays in place; only its values are suppressed.
  const includeEndOfSem = options.includeEndOfSem !== false;
  const monthCount = options.months.length;
  const firstMonthColumn = 5;
  const totalColumn = firstMonthColumn + monthCount;
  const remarksColumn = totalColumn + 1;
  const columnCount = remarksColumn;

  const ws = wb.addWorksheet('Semester Summary', {
    properties: { defaultRowHeight: 20 },
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  ws.columns = [
    { width: 16 },
    { width: 38 },
    { width: 13 },
    { width: 13 },
    ...options.months.map(() => ({ width: 12 })),
    { width: 18 },
    { width: 24 },
  ];

  const asOf = options.stock?.asOf ? new Date(options.stock.asOf) : undefined;
  writeSheetHeader(wb, ws, {
    columnCount,
    title: 'Laboratory Usage Frequency Record',
    subtitle: `Semester Summary: ${options.semester.label}`,
    detailLine: semesterLine(options.semester, asOf, false),
  });

  const monthHeaders = options.months.map((month) => monthShortLabel(month.year, month.month));
  writeTableHeader(
    ws,
    [
      'Unit Code',
      'Item Descripton',
      'Start of Sem',
      'End of Sem',
      ...monthHeaders,
      'Semester Total Usage',
      'Remarks',
    ],
    remarksColumn,
  );

  const monthlyByItem = new Map<string, number[]>();
  options.monthlyData.forEach((data, index) => {
    for (const item of data.items ?? []) {
      const counts = monthlyByItem.get(item.itemId) ?? Array(monthCount).fill(0);
      counts[index] = Number(item.timesBorrowed ?? 0);
      monthlyByItem.set(item.itemId, counts);
    }
  });

  let currentRowIdx = 9;
  for (const item of options.stock?.items ?? []) {
    const counts = monthlyByItem.get(item.itemId) ?? Array(monthCount).fill(0);
    const dataRow = ws.getRow(currentRowIdx);

    dataRow.getCell(1).value = item.code;
    dataRow.getCell(2).value = item.name;
    dataRow.getCell(3).value = Number(item.startBookQuantity ?? 0);
    if (includeEndOfSem) {
      dataRow.getCell(4).value = Number(item.endOfSem ?? 0);
    }

    let total = 0;
    for (let i = 0; i < monthCount; i++) {
      const value = Number(counts[i] ?? 0);
      total += value;
      dataRow.getCell(firstMonthColumn + i).value = value;
    }
    const lastMonthColumn = columnLetter(totalColumn - 1);
    dataRow.getCell(totalColumn).value = {
      formula: `SUM(${columnLetter(firstMonthColumn)}${currentRowIdx}:${lastMonthColumn}${currentRowIdx})`,
      result: total,
      date1904: false,
    };

    for (let c = 3; c <= totalColumn; c++) {
      dataRow.getCell(c).alignment = { horizontal: 'center' };
    }
    dataRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    dataRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    dataRow.getCell(remarksColumn).alignment = {
      horizontal: 'left',
      vertical: 'middle',
      wrapText: true,
    };

    for (let c = 1; c <= columnCount; c++) {
      dataRow.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FF333333' } },
        left: { style: 'thin', color: { argb: 'FF333333' } },
        bottom: { style: 'thin', color: { argb: 'FF333333' } },
        right: { style: 'thin', color: { argb: 'FF333333' } },
      };
    }
    currentRowIdx++;
  }

  writeSignature(ws, {
    columnCount,
    variant: 'APPARATUS',
    preparedBy: options.preparedBy,
    reviewedBy: options.reviewedBy,
    startRow: currentRowIdx,
  });
  return ws;
}
