import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { BorrowBatchModel } from '../models/BorrowBatch';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ConditionLogModel } from '../models/ConditionLog';
import { ChemicalModel } from '../models/Chemical';
import { ChemicalTransactionModel } from '../models/ChemicalTransaction';
import { fromMilli } from '../utils/amounts';
import { InventoryMovementModel } from '../models/InventoryMovement';
import {
  bookQuantity,
  emptyQuantities,
  groupStatus,
  QuantityBuckets,
  totalQuantity,
} from '../models/apparatusGroup';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { ConflictError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { SemesterView, SemesterService } from './SemesterService';
import {
  clipMonthToSemester,
  dateOnlyValue,
  formatSemesterDate,
  monthShortLabel,
  parseSemesterDate,
  semesterMonths,
  semesterStatus,
  type SemesterMonth,
} from '../utils/semester';

const MONTH_FULL_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_SHORT_NAMES = [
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
function columnLetter(index: number): string {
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

function semesterLine(semester: SemesterView, asOf?: Date, includeLabel = true): string {
  const parts: string[] = [];
  if (includeLabel) parts.push(`Semester: ${semester.label}`);
  parts.push(`Start of Semester: ${displayDate(semester.startDate)}`);
  parts.push(`End of Semester: ${displayDate(semester.endDate)}`);
  if (asOf) parts.push(`As of: ${displayDate(asOf)}`);
  return parts.join('     |     ');
}

function writeSheetHeader(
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

function writeTableHeader(ws: ExcelJS.Worksheet, headers: string[], remarksColumn: number) {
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

function writeSignature(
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

// All reports aggregate from stored records -- no hardcoded values.
export const ReportService = {
  // Totals count physical pieces rather than catalog rows -- the lab owns nine
  // microscopes, not one "microscope" catalog. Missing apparatus is excluded:
  // it is tracked for reporting but is no longer on hand.
  async summary() {
    const now = new Date();
    const [equipmentAgg, apparatusAgg, active, overdue] = await Promise.all([
      EquipmentModel.aggregate<{ total: number }>([
        { $match: { active: true } },
        { $project: { total: { $size: { $ifNull: ['$units', []] } } } },
        { $group: { _id: null, total: { $sum: '$total' } } },
      ]),
      ApparatusModel.aggregate<{ total: number }>([
        {
          $project: {
            total: {
              $add: [
                { $ifNull: ['$group.quantities.pending', 0] },
                { $ifNull: ['$group.quantities.available', 0] },
                { $ifNull: ['$group.quantities.borrowed', 0] },
                { $ifNull: ['$group.quantities.damaged', 0] },
                { $ifNull: ['$group.quantities.maintenance', 0] },
                { $ifNull: ['$group.quantities.retired', 0] },
              ],
            },
          },
        },
        { $group: { _id: null, total: { $sum: '$total' } } },
      ]),
      BorrowingTransactionModel.countDocuments({ status: 'ACTIVE' }),
      BorrowingTransactionModel.countDocuments({ status: 'ACTIVE', expectedReturnAt: { $lt: now } }),
    ]);
    return {
      totalEquipment: equipmentAgg[0]?.total ?? 0,
      totalApparatus: apparatusAgg[0]?.total ?? 0,
      activeTransactions: active,
      overdueTransactions: overdue,
      generatedAt: now,
    };
  },
  // Grouped by the catalog record so a lab sees "this microscope type is the
  // most borrowed". One transaction now carries `item` directly, so there is no
  // array to unwind. Names are resolved in JS rather than with two
  // cross-collection $lookups, which keeps the pipeline readable.
  async mostBorrowed(limit = 10) {
    const grouped = await BorrowingTransactionModel.aggregate<{
      _id: { itemKind: string; itemId: string };
      timesBorrowed: number;
      totalQty: number;
    }>([
      {
        $group: {
          _id: { itemKind: '$item.itemKind', itemId: '$item.itemId' },
          timesBorrowed: { $sum: 1 },
          totalQty: { $sum: { $ifNull: ['$item.quantity', 1] } },
        },
      },
      { $sort: { timesBorrowed: -1 } },
      { $limit: limit },
    ]);

    const eqIds = grouped.filter((g) => g._id.itemKind === 'EQUIPMENT').map((g) => g._id.itemId);
    const apIds = grouped.filter((g) => g._id.itemKind === 'APPARATUS').map((g) => g._id.itemId);
    const [eqs, aps] = await Promise.all([
      EquipmentModel.find({ equipmentId: { $in: eqIds } }).select('equipmentId code name').lean(),
      ApparatusModel.find({ apparatusId: { $in: apIds } }).select('apparatusId code name').lean(),
    ]);
    const names = new Map<string, { code: string; name: string }>();
    for (const e of eqs as any[]) names.set(`EQUIPMENT:${e.equipmentId}`, { code: e.code, name: e.name });
    for (const a of aps as any[]) names.set(`APPARATUS:${a.apparatusId}`, { code: a.code, name: a.name });

    return grouped.map((g) => {
      const hit = names.get(`${g._id.itemKind}:${g._id.itemId}`);
      return {
        itemKind: g._id.itemKind,
        itemId: g._id.itemId,
        code: hit?.code ?? '--',
        name: hit?.name ?? 'Unknown item',
        timesBorrowed: g.timesBorrowed,
        totalQty: g.totalQty,
      };
    });
  },
  // Borrowing events per month: one row per batch, not per item. The batch is
  // the thing staff think of as "a borrowing".
  borrowingByMonth(year: number) {
    return BorrowBatchModel.aggregate([
      { $match: { borrowedAt: { $gte: new Date(year, 0, 1), $lt: new Date(year + 1, 0, 1) } } },
      { $group: { _id: { $month: '$borrowedAt' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
  },
  conditionStats() {
    return ConditionLogModel.aggregate([
      { $group: { _id: '$newCondition', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
  },
  overdueList(limit = 100) {
    return BorrowingTransactionModel.find({
      status: 'ACTIVE',
      expectedReturnAt: { $lt: new Date() },
    }).sort({ expectedReturnAt: 1 }).limit(limit);
  },
  async borrowingHistoryExcel(): Promise<Buffer> {
    const txns = await BorrowingTransactionModel.find().sort({ borrowedAt: -1 }).limit(2000).lean();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Borrowing History');
    ws.columns = [
      { header: 'Transaction ID', key: 'transactionId', width: 16 },
      { header: 'Batch', key: 'batchId', width: 16 },
      { header: 'Borrower', key: 'borrower', width: 24 },
      { header: 'ID Number', key: 'idNumber', width: 16 },
      { header: 'Item', key: 'item', width: 30 },
      { header: 'Borrowed At', key: 'borrowedAt', width: 20 },
      { header: 'Expected Return', key: 'expected', width: 20 },
      { header: 'Returned At', key: 'returnedAt', width: 20 },
      { header: 'Status', key: 'status', width: 14 },
    ];
    for (const t of txns) {
      const item = (t as any).item;
      ws.addRow({
        transactionId: t.transactionId,
        batchId: t.batchId,
        borrower: (t.borrower as any)?.fullName,
        idNumber: (t.borrower as any)?.studentId,
        item: item ? `${item.code} - ${item.name}` : '',
        borrowedAt: t.borrowedAt,
        expected: t.expectedReturnAt,
        returnedAt: t.returnedAt,
        status: t.status,
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  },
  async monthlyItemSummary(params: {
    year?: number;
    month?: number;
    kind?: 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL' | 'ALL';
    search?: string;
    /** When supplied, the month is clipped to this saved semester. */
    semesterId?: string;
    /** Adds the per-unit breakdown the Excel export renders one row per item. */
    includeUnits?: boolean;
  }) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const year = params.year && !isNaN(Number(params.year)) ? Number(params.year) : currentYear;
    const month =
      params.month && !isNaN(Number(params.month)) && Number(params.month) >= 1 && Number(params.month) <= 12
        ? Number(params.month)
        : undefined;
    const kind = params.kind || 'ALL';
    const search = params.search?.trim().toLowerCase();

    // A saved semester owns the report window. The selected calendar month is
    // clipped to the semester, so August starts on Aug 12 and December ends on
    // Dec 12 instead of showing the whole calendar month.
    const semester = params.semesterId ? await SemesterService.getById(params.semesterId) : null;
    let periodStart: Date | null = null;
    let periodEnd: Date | null = null;
    if (semester) {
      if (semester.status === 'UPCOMING') {
        throw new ConflictError(ErrorCodes.SEMESTER_NOT_STARTED, 'This semester has not started yet.');
      }
      if (!month) {
        throw new ValidationError('Choose a month to report on.');
      }
      const clipped = clipMonthToSemester(year, month, semester.startDate, semester.endDate);
      if (!clipped) {
        throw new ValidationError('The selected month is outside this semester.');
      }
      if (semester.status === 'ACTIVE' && clipped.start > now) {
        throw new ValidationError('The selected month has not started yet.');
      }
      periodStart = clipped.start;
      periodEnd = clipped.end;
    }

    // Chemicals are a separate ledger with amounts instead of borrow events, so
    // they get their own aggregation but keep the same weekly response shape.
    if (kind === 'CHEMICAL') {
      return this.chemicalMonthlySummary({
        year,
        month,
        semester,
        periodStart,
        periodEnd,
        search,
      });
    }

    // 1. Fetch catalogs based on kind filter
    const eqQuery: any = { active: true };
    const apQuery: any = {};

    const [equipmentList, apparatusList] = await Promise.all([
      kind === 'APPARATUS' ? [] : EquipmentModel.find(eqQuery).select('equipmentId code name units active').lean(),
      kind === 'EQUIPMENT' ? [] : ApparatusModel.find(apQuery).select('apparatusId code name category group').lean(),
    ]);

    // 2. Fetch all transactions for this year to populate month-by-month counts
    const yearStart = new Date(year, 0, 1);
    const yearEnd = new Date(year + 1, 0, 1);

    const txns = await BorrowingTransactionModel.find({
      borrowedAt: { $gte: yearStart, $lt: yearEnd },
    }).select('item borrowedAt status expectedReturnAt').lean();

    type ItemStats = {
      /** Borrow transactions in the selected month, not pieces. */
      timesBorrowedInPeriod: number;
      /** Pieces still out on loan. */
      activeCount: number;
      /** Pieces returned on completed transactions. */
      returnedCount: number;
      /** Pieces still out past their expected return date. */
      overdueCount: number;
      /** Borrow transactions per calendar month. */
      monthlyCounts: number[];
      /** Borrow transactions per week-of-month bucket. */
      weeklyCounts: [number, number, number, number, number];
      /** Borrow transactions in the selected year. */
      totalYearBorrows: number;
    };

    // The per-unit breakdown mirrors the same counters when the Excel export
    // asks for it: equipment rows are physical units, apparatus is one group
    // row. Frequency counters count borrow transactions; stock-state counters
    // (active/returned/overdue) count pieces.
    const unitStatsMap = new Map<string, ItemStats>();
    const statsMap = new Map<string, ItemStats>();

    const emptyStats = (): ItemStats => ({
      timesBorrowedInPeriod: 0,
      activeCount: 0,
      returnedCount: 0,
      overdueCount: 0,
      monthlyCounts: Array(12).fill(0),
      weeklyCounts: [0, 0, 0, 0, 0],
      totalYearBorrows: 0,
    });

    const bumpStats = (stat: ItemStats, t: any) => {
      const tDate = new Date(t.borrowedAt);
      const tMonth = tDate.getMonth() + 1; // 1..12
      // Frequency is measured in borrow events, not pieces. An apparatus
      // transaction can carry several pieces; counting its quantity here would
      // make one borrow of five beakers look like five separate borrows.
      // The stock-state counters below still use the piece quantity.
      const quantity = t.item?.quantity ?? 1;
      stat.totalYearBorrows += 1;
      stat.monthlyCounts[tMonth - 1] += 1;

      // In the selected period? A saved semester clips the calendar month to
      // the exact university-defined start/end dates.
      if (periodStart && tDate < periodStart) return;
      if (periodEnd && tDate > periodEnd) return;
      if (!periodStart && month && tMonth !== month) return;

      stat.timesBorrowedInPeriod += 1;
      const day = tDate.getDate();
      // 7-day blocks: Days 1-7 (W1), 8-14 (W2), 15-21 (W3), 22-28 (W4), 29+ (W5)
      const weekIdx = day <= 7 ? 0 : day <= 14 ? 1 : day <= 21 ? 2 : day <= 28 ? 3 : 4;
      stat.weeklyCounts[weekIdx] += 1;

      const returnedQuantity = t.item?.returnedQuantity ?? (t.status === 'COMPLETED' ? quantity : 0);
      if (t.status === 'ACTIVE') {
        stat.activeCount += Math.max(0, quantity - returnedQuantity);
        if (new Date(t.expectedReturnAt) < now) {
          stat.overdueCount += Math.max(0, quantity - returnedQuantity);
        }
      } else if (t.status === 'COMPLETED') {
        stat.returnedCount += returnedQuantity;
      }
    };

    for (const t of txns) {
      if (!t.item) continue;
      const key = `${t.item.itemKind}:${t.item.itemId}`;
      let stat = statsMap.get(key);
      if (!stat) {
        stat = emptyStats();
        statsMap.set(key, stat);
      }
      bumpStats(stat, t);

      if (params.includeUnits && t.item.unitId) {
        const unitKey = `${t.item.itemKind}:${t.item.unitId}`;
        let unitStat = unitStatsMap.get(unitKey);
        if (!unitStat) {
          unitStat = emptyStats();
          unitStatsMap.set(unitKey, unitStat);
        }
        bumpStats(unitStat, t);
      }
    }

    // 3. Build item summary objects
    type UnitUsage = {
      unitId: string;
      code: string;
      serialNumber?: string;
      status?: string;
      condition?: string;
      timesBorrowed: number;
      activeCount: number;
      returnedCount: number;
      overdueCount: number;
      weeklyCounts: [number, number, number, number, number];
    };

    const allItems: Array<{
      itemKind: 'EQUIPMENT' | 'APPARATUS';
      itemId: string;
      code: string;
      name: string;
      category?: string;
      totalUnits: number;
      timesBorrowed: number;
      activeCount: number;
      returnedCount: number;
      overdueCount: number;
      monthlyCounts: number[];
      weeklyCounts: [number, number, number, number, number];
      totalYearBorrows: number;
      units?: UnitUsage[];
    }> = [];

    const unitRows = (itemKind: 'EQUIPMENT' | 'APPARATUS', units: any[]): UnitUsage[] =>
      (units ?? [])
        .map((u: any) => {
          const stat = unitStatsMap.get(`${itemKind}:${u.unitId}`);
          return {
            unitId: u.unitId,
            code: u.code,
            serialNumber: u.serialNumber,
            status: u.status,
            condition: u.condition,
            timesBorrowed: stat?.timesBorrowedInPeriod ?? 0,
            activeCount: stat?.activeCount ?? 0,
            returnedCount: stat?.returnedCount ?? 0,
            overdueCount: stat?.overdueCount ?? 0,
            weeklyCounts: stat?.weeklyCounts ?? [0, 0, 0, 0, 0],
          };
        })
        // Codes are zero-padded, so a plain string sort is the natural order.
        .sort((a, b) => a.code.localeCompare(b.code));

    for (const e of equipmentList as any[]) {
      const key = `EQUIPMENT:${e.equipmentId}`;
      const stat = statsMap.get(key) || emptyStats();
      allItems.push({
        itemKind: 'EQUIPMENT',
        itemId: e.equipmentId,
        code: e.code,
        name: e.name,
        totalUnits: e.units?.length || 0,
        timesBorrowed: stat.timesBorrowedInPeriod,
        activeCount: stat.activeCount,
        returnedCount: stat.returnedCount,
        overdueCount: stat.overdueCount,
        monthlyCounts: stat.monthlyCounts,
        weeklyCounts: stat.weeklyCounts,
        totalYearBorrows: stat.totalYearBorrows,
        ...(params.includeUnits ? { units: unitRows('EQUIPMENT', e.units) } : {}),
      });
    }

    for (const a of apparatusList as any[]) {
      const key = `APPARATUS:${a.apparatusId}`;
      const stat = statsMap.get(key) || emptyStats();
      const group = a.group;
      const groupQuantities = group?.quantities ?? emptyQuantities();
      const groupRow: UnitUsage = {
        unitId: group?.groupId ?? a.apparatusId,
        code: group?.code ?? a.code,
        status: groupStatus(groupQuantities, a.disposable),
        condition: (groupQuantities.damaged ?? 0) > 0 ? 'DAMAGED' : 'GOOD',
        timesBorrowed: stat.timesBorrowedInPeriod,
        activeCount: stat.activeCount,
        returnedCount: stat.returnedCount,
        overdueCount: stat.overdueCount,
        weeklyCounts: stat.weeklyCounts,
      };
      allItems.push({
        itemKind: 'APPARATUS',
        itemId: a.apparatusId,
        code: group?.code ?? a.code,
        name: a.name,
        category: a.category ?? '',
        totalUnits: totalQuantity(groupQuantities),
        timesBorrowed: stat.timesBorrowedInPeriod,
        activeCount: stat.activeCount,
        returnedCount: stat.returnedCount,
        overdueCount: stat.overdueCount,
        monthlyCounts: stat.monthlyCounts,
        weeklyCounts: stat.weeklyCounts,
        totalYearBorrows: stat.totalYearBorrows,
        ...(params.includeUnits ? { units: [groupRow] } : {}),
      });
    }

    // 4. Filter by search query if present
    let filtered = allItems;
    if (search) {
      filtered = filtered.filter(
        (item) =>
          item.name.toLowerCase().includes(search) ||
          item.code.toLowerCase().includes(search),
      );
    }

    // 5. Default sort: highest timesBorrowed in period first, then name
    filtered.sort((a, b) => b.timesBorrowed - a.timesBorrowed || a.name.localeCompare(b.name));

    const totalBorrowsInPeriod = filtered.reduce((acc, it) => acc + it.timesBorrowed, 0);
    const activeLoansInPeriod = filtered.reduce((acc, it) => acc + it.activeCount, 0);
    const returnedInPeriod = filtered.reduce((acc, it) => acc + it.returnedCount, 0);
    const overdueInPeriod = filtered.reduce((acc, it) => acc + it.overdueCount, 0);
    const totalItemsCount = filtered.length;
    const itemsBorrowedCount = filtered.filter((it) => it.timesBorrowed > 0).length;

    return {
      year,
      month: month ?? null,
      semester,
      periodStart: periodStart?.toISOString() ?? null,
      periodEnd: periodEnd?.toISOString() ?? null,
      totalItems: totalItemsCount,
      itemsBorrowed: itemsBorrowedCount,
      totalBorrows: totalBorrowsInPeriod,
      activeLoans: activeLoansInPeriod,
      returnedLoans: returnedInPeriod,
      overdueLoans: overdueInPeriod,
      items: filtered,
    };
  },
  /**
   * Chemical usage for the same monthly/weekly buckets as equipment. Amounts
   * are in each item's own base unit (mL or g), so top-level totals mix units
   * and are informational only; the UI hides them for chemicals.
   */
  async chemicalMonthlySummary(params: {
    year: number;
    month?: number;
    semester: SemesterView | null;
    periodStart: Date | null;
    periodEnd: Date | null;
    search?: string;
  }) {
    const yearStart = new Date(params.year, 0, 1);
    const yearEnd = new Date(params.year + 1, 0, 1);

    const [chemicals, usages] = await Promise.all([
      ChemicalModel.find({})
        .select('chemicalId code name form unit remainingMilli packageSizeMilli active')
        .lean(),
      ChemicalTransactionModel.find({
        type: 'USE',
        timestamp: { $gte: yearStart, $lt: yearEnd },
      })
        .select('timestamp lines')
        .lean(),
    ]);

    type ChemicalStats = {
      monthlyMilli: number[];
      weeklyMilli: [number, number, number, number, number];
      periodMilli: number;
      yearMilli: number;
    };
    const emptyStats = (): ChemicalStats => ({
      monthlyMilli: Array(12).fill(0),
      weeklyMilli: [0, 0, 0, 0, 0],
      periodMilli: 0,
      yearMilli: 0,
    });
    const stats = new Map<string, ChemicalStats>();

    for (const usage of usages as any[]) {
      const at = new Date(usage.timestamp);
      const usageMonth = at.getMonth();
      for (const line of usage.lines ?? []) {
        let stat = stats.get(line.chemicalId);
        if (!stat) {
          stat = emptyStats();
          stats.set(line.chemicalId, stat);
        }
        stat.monthlyMilli[usageMonth] += line.amountMilli;
        stat.yearMilli += line.amountMilli;

        if (params.periodStart && at < params.periodStart) continue;
        if (params.periodEnd && at > params.periodEnd) continue;
        if (!params.periodStart && params.month && usageMonth + 1 !== params.month) continue;

        stat.periodMilli += line.amountMilli;
        const day = at.getDate();
        const weekIdx = day <= 7 ? 0 : day <= 14 ? 1 : day <= 21 ? 2 : day <= 28 ? 3 : 4;
        stat.weeklyMilli[weekIdx] += line.amountMilli;
      }
    }

    const search = params.search?.trim().toLowerCase();
    const items = (chemicals as any[])
      .map((chemical) => {
        const stat = stats.get(chemical.chemicalId) ?? emptyStats();
        return { chemical, stat };
      })
      // Archived products still show when they were used in this period;
      // active ones always show, even at zero, so the sheet matches the shelf.
      .filter(({ chemical, stat }) => chemical.active || stat.periodMilli > 0)
      .filter(
        ({ chemical }) =>
          !search ||
          chemical.name.toLowerCase().includes(search) ||
          chemical.code.toLowerCase().includes(search),
      )
      .map(({ chemical, stat }) => ({
        itemKind: 'CHEMICAL' as const,
        itemId: chemical.chemicalId,
        code: chemical.code,
        name: chemical.name,
        form: chemical.form,
        unit: chemical.unit,
        totalUnits: fromMilli(chemical.remainingMilli),
        timesBorrowed: fromMilli(stat.periodMilli),
        activeCount: 0,
        returnedCount: 0,
        overdueCount: 0,
        monthlyCounts: stat.monthlyMilli.map(fromMilli),
        weeklyCounts: stat.weeklyMilli.map(fromMilli) as [number, number, number, number, number],
        totalYearBorrows: fromMilli(stat.yearMilli),
        // Chemicals have no per-unit rows; the empty list keeps the report item
        // shape identical for callers that always read `units`.
        units: [] as any[],
      }))
      .sort((a, b) => b.timesBorrowed - a.timesBorrowed || a.name.localeCompare(b.name));

    return {
      year: params.year,
      month: params.month ?? null,
      semester: params.semester,
      periodStart: params.periodStart?.toISOString() ?? null,
      periodEnd: params.periodEnd?.toISOString() ?? null,
      totalItems: items.length,
      itemsBorrowed: items.filter((item) => item.timesBorrowed > 0).length,
      totalBorrows: items.reduce((sum, item) => sum + item.timesBorrowed, 0),
      activeLoans: 0,
      returnedLoans: 0,
      overdueLoans: 0,
      items,
    };
  },

  /**
   * Semester quantities for apparatus groups. Start and end balances are
   * replayed from the movement ledger so a past range shows the real opening
   * and closing stock. Groups created before the movement ledger existed have
   * no history to replay, so their live balance is used instead of reporting 0.
   */
  async semesterItemSummary(params: {
    /** Saved semester. Takes precedence over start/end. */
    semesterId?: string;
    /** Legacy/custom range fallback for direct API callers. */
    start?: string;
    end?: string;
    search?: string;
  }) {
    const now = new Date();
    const semester = params.semesterId ? await SemesterService.getById(params.semesterId) : null;

    let start: Date;
    let end: Date;
    let asOf: Date | undefined;
    if (semester) {
      if (semester.status === 'UPCOMING') {
        throw new ConflictError(ErrorCodes.SEMESTER_NOT_STARTED, 'This semester has not started yet.');
      }
      start = semester.startDate;
      // A closed semester is frozen at its end date. An active one reports the
      // end balance as of today, which is what staff can actually verify.
      end = semester.status === 'ACTIVE'
        ? new Date(Math.min(now.getTime(), semester.endDate.getTime()))
        : semester.endDate;
      asOf = semester.status === 'ACTIVE' ? end : undefined;
    } else {
      start = params.start
        ? parseSemesterDate(params.start, 'start')
        : new Date(now.getFullYear(), 0, 1);
      end = params.end ? parseSemesterDate(params.end, 'end') : now;
    }

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new ValidationError('Semester start and end must be valid dates');
    }
    if (end < start) throw new ValidationError('Semester end must be after the start');

    const search = params.search?.trim().toLowerCase();
    const catalogs = await ApparatusModel.find({})
      .select('apparatusId code name category group')
      .lean();

    const ids = (catalogs as any[]).map((c) => c.apparatusId);
    // Keep movements after a closed semester's end in the ledger read: the
    // fallback rewinds today's live balance, so it must undo those changes too.
    const movements = await InventoryMovementModel.find({
      itemKind: 'APPARATUS',
      itemId: { $in: ids },
      timestamp: { $lte: now },
    })
      .select('itemId unitId type quantity quantityDelta fromBucket toBucket timestamp')
      .sort({ timestamp: 1 })
      .lean();

    const byItem = new Map<string, any[]>();
    for (const movement of movements as any[]) {
      const list = byItem.get(movement.itemId) ?? [];
      list.push(movement);
      byItem.set(movement.itemId, list);
    }

    const applyMovement = (buckets: QuantityBuckets, movement: any) => {
      const quantity = movement.quantity ?? 1;
      if (movement.fromBucket) {
        buckets[movement.fromBucket as keyof QuantityBuckets] = Math.max(
          0,
          buckets[movement.fromBucket as keyof QuantityBuckets] - quantity,
        );
      }
      if (movement.toBucket) {
        buckets[movement.toBucket as keyof QuantityBuckets] += quantity;
      }
      if (!movement.fromBucket && !movement.toBucket) {
        // Legacy movements stored only the delta.
        if (movement.type === 'BORROW') {
          buckets.available = Math.max(0, buckets.available - quantity);
          buckets.borrowed += quantity;
        } else if (movement.type === 'RETURN') {
          buckets.borrowed = Math.max(0, buckets.borrowed - quantity);
          buckets.available += quantity;
        } else if (movement.type === 'DAMAGED') {
          buckets.borrowed = Math.max(0, buckets.borrowed - quantity);
          buckets.damaged += quantity;
        } else if (movement.type === 'LOST') {
          buckets.borrowed = Math.max(0, buckets.borrowed - quantity);
          buckets.missing += quantity;
        } else if ((movement.quantityDelta ?? 0) > 0) {
          buckets.available += movement.quantityDelta;
        }
      }
    };

    const bucketsAt = (list: any[], cutoff: Date, inclusive: boolean): QuantityBuckets => {
      const buckets = emptyQuantities();
      for (const movement of list) {
        const at = new Date(movement.timestamp);
        if (at > cutoff || (!inclusive && at.getTime() === cutoff.getTime())) break;
        applyMovement(buckets, movement);
      }
      return buckets;
    };

    /** Replay every movement before `endIndex`; used for an item's first use. */
    const bucketsThrough = (list: any[], endIndex: number): QuantityBuckets => {
      const buckets = emptyQuantities();
      for (let i = 0; i < endIndex; i += 1) applyMovement(buckets, list[i]);
      return buckets;
    };

    /**
     * Rewind the live balance to a cutoff by undoing movements after it. This
     * is the fallback for legacy groups whose movement history starts after
     * their stock did: a forward replay from zero would report an opening count
     * of 0 even though the group already held stock.
     */
    const bucketsBefore = (
      list: any[],
      cutoff: Date,
      inclusive: boolean,
      current: QuantityBuckets,
    ): QuantityBuckets => {
      const buckets: QuantityBuckets = { ...current };
      const add = (bucket: keyof QuantityBuckets, quantity: number) => {
        buckets[bucket] += quantity;
      };
      const subtract = (bucket: keyof QuantityBuckets, quantity: number) => {
        buckets[bucket] = Math.max(0, buckets[bucket] - quantity);
      };

      for (let i = list.length - 1; i >= 0; i -= 1) {
        const movement = list[i];
        const at = new Date(movement.timestamp);
        if (at < cutoff) break;
        if (at.getTime() === cutoff.getTime() && inclusive) continue;
        const quantity = movement.quantity ?? 1;
        if (movement.fromBucket) add(movement.fromBucket as keyof QuantityBuckets, quantity);
        if (movement.toBucket) subtract(movement.toBucket as keyof QuantityBuckets, quantity);
        if (!movement.fromBucket && !movement.toBucket) {
          // Legacy movements stored only the delta.
          if (movement.type === 'BORROW') {
            subtract('borrowed', quantity);
            add('available', quantity);
          } else if (movement.type === 'RETURN') {
            subtract('available', quantity);
            add('borrowed', quantity);
          } else if (movement.type === 'DAMAGED') {
            subtract('damaged', quantity);
            add('borrowed', quantity);
          } else if (movement.type === 'LOST') {
            subtract('missing', quantity);
            add('borrowed', quantity);
          } else if ((movement.quantityDelta ?? 0) !== 0) {
            subtract('available', movement.quantityDelta);
          }
        }
      }
      return buckets;
    };

    const periodLabels = ['Weeks 1-7', 'Weeks 8-14', 'Weeks 15-21', 'Weeks 22-28', 'Weeks 29-end'];
    const rows = (catalogs as any[])
      .map((catalog) => {
        const list = byItem.get(catalog.apparatusId) ?? [];
        const current: QuantityBuckets = {
          ...emptyQuantities(),
          ...(catalog.group?.quantities ?? {}),
        };
        const forwardStart = bucketsAt(list, start, false);
        const forwardEnd = bucketsAt(list, end, true);
        // Legacy groups can hold stock without an INITIAL_STOCK movement. If
        // the ledger's closing balance does not match the live group, rewind
        // from the live balance so Start/End do not silently read zero.
        const ledgerMatchesCurrent =
          bookQuantity(forwardEnd) === bookQuantity(current);

        const firstMovementAt = list.length ? new Date(list[0].timestamp) : null;
        // A group registered after the semester opened still has an opening
        // count: the stock it was created with. Use the state just before the
        // first real use, not zero, so an item that is in inventory is never
        // shown with no start-of-semester quantity. A group whose first
        // movement lands after the semester ended did not exist in the period
        // and must keep reporting zero.
        const firstUseIndex = list.findIndex(
          (movement) =>
            movement.type === 'BORROW' ||
            movement.type === 'RETURN' ||
            movement.type === 'DAMAGED' ||
            movement.type === 'LOST' ||
            movement.type === 'RETIRED' ||
            (movement.fromBucket && movement.fromBucket !== 'pending'),
        );
        const openingBuckets =
          firstUseIndex >= 0 ? bucketsThrough(list, firstUseIndex) : current;
        const registeredDuringSemester =
          firstMovementAt !== null &&
          firstMovementAt > start &&
          firstMovementAt <= end;
        const openedAfterStart =
          registeredDuringSemester &&
          bookQuantity(forwardStart) === 0 &&
          bookQuantity(openingBuckets) > 0;

        const startBuckets = openedAfterStart
          ? openingBuckets
          : ledgerMatchesCurrent
            ? forwardStart
            : bucketsBefore(list, start, false, current);
        const endBuckets = ledgerMatchesCurrent
          ? forwardEnd
          : bucketsBefore(list, end, true, current);
        const borrowedPeriods = [0, 0, 0, 0, 0];
        let borrowed = 0;
        let returned = 0;
        let damaged = 0;
        let missing = 0;
        let added = 0;
        for (const movement of list) {
          const at = new Date(movement.timestamp);
          if (at < start || at > end) continue;
          const quantity = movement.quantity ?? 1;
          const dayIndex = Math.min(4, Math.floor((at.getTime() - start.getTime()) / 86_400_000 / 7));
          if (movement.type === 'BORROW') {
            borrowed += quantity;
            borrowedPeriods[Math.max(0, dayIndex)] += quantity;
          } else if (movement.type === 'RETURN') {
            returned += quantity;
          } else if (movement.type === 'DAMAGED') {
            damaged += quantity;
          } else if (movement.type === 'LOST') {
            missing += quantity;
          }

          // Stock added during the period has a destination bucket and no
          // source: initial stock, replenishment, or a cross-registry move.
          if (!movement.fromBucket) {
            if (
              movement.toBucket &&
              (movement.type === 'INITIAL_STOCK' || movement.type === 'ADJUSTMENT')
            ) {
              added += quantity;
            } else if (
              !movement.toBucket &&
              (movement.quantityDelta ?? 0) > 0 &&
              movement.type !== 'BORROW' &&
              movement.type !== 'RETURN'
            ) {
              added += movement.quantityDelta;
            }
          }
        }

        const startBookQuantity = bookQuantity(startBuckets);
        const endDamaged = endBuckets.damaged;
        const endMissing = endBuckets.missing;
        const endRetired = endBuckets.retired;
        const endBorrowed = endBuckets.borrowed;
        // Rebuild from the ending book count so every removal reduces the
        // balance. In the normal flow this equals start + added - deductions;
        // it also catches a unit moved to the other registry, which leaves
        // `available` without being an addition or one of the loss buckets.
        const endOfSem =
          bookQuantity(endBuckets) - endDamaged - endMissing - endRetired - endBorrowed;
        return {
          itemKind: 'APPARATUS' as const,
          itemId: catalog.apparatusId,
          unitId: catalog.group?.groupId ?? catalog.apparatusId,
          code: catalog.group?.code ?? catalog.code,
          catalogCode: catalog.code,
          name: catalog.name,
          category: catalog.category,
          // Existing counts stay for older callers and the semester-items API.
          startQuantity: totalQuantity(startBuckets),
          endQuantity: totalQuantity(endBuckets),
          // Book count is the honest opening: it includes pieces already missing
          // before the semester, so the end formula does not double-count them.
          startBookQuantity,
          endOfSem,
          addedQuantity: added,
          startAvailable: startBuckets.available,
          endAvailable: endBuckets.available,
          endDamaged,
          endMissing,
          endRetired,
          endBorrowed,
          currentQuantity: totalQuantity(current),
          borrowedQuantity: borrowed,
          returnedQuantity: returned,
          damagedQuantity: damaged,
          missingQuantity: missing,
          periodCounts: borrowedPeriods,
          status: groupStatus(current, catalog.disposable),
        };
      })
      .filter(
        (row) =>
          !search ||
          row.name.toLowerCase().includes(search) ||
          row.code.toLowerCase().includes(search) ||
          row.catalogCode.toLowerCase().includes(search) ||
          row.category.toLowerCase().includes(search),
      )
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

    return {
      start: start.toISOString(),
      end: end.toISOString(),
      asOf: asOf?.toISOString() ?? null,
      semester,
      periodLabels,
      totalGroups: rows.length,
      totalStart: rows.reduce((sum, row) => sum + row.startQuantity, 0),
      totalEnd: rows.reduce((sum, row) => sum + row.endQuantity, 0),
      totalStartBook: rows.reduce((sum, row) => sum + row.startBookQuantity, 0),
      totalEndOfSem: rows.reduce((sum, row) => sum + row.endOfSem, 0),
      totalAdded: rows.reduce((sum, row) => sum + row.addedQuantity, 0),
      totalEndDamaged: rows.reduce((sum, row) => sum + row.endDamaged, 0),
      totalEndMissing: rows.reduce((sum, row) => sum + row.endMissing, 0),
      totalEndRetired: rows.reduce((sum, row) => sum + row.endRetired, 0),
      totalEndBorrowed: rows.reduce((sum, row) => sum + row.endBorrowed, 0),
      totalBorrowed: rows.reduce((sum, row) => sum + row.borrowedQuantity, 0),
      totalReturned: rows.reduce((sum, row) => sum + row.returnedQuantity, 0),
      totalDamaged: rows.reduce((sum, row) => sum + row.damagedQuantity, 0),
      totalMissing: rows.reduce((sum, row) => sum + row.missingQuantity, 0),
      items: rows,
    };
  },
  async monthlyItemSummaryExcel(params: {
    year?: number;
    month?: number;
    kind?: 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL' | 'ALL';
    /** MONTH = one month/one worksheet; SEMESTER = summary + every month. */
    scope?: 'MONTH' | 'SEMESTER';
    semesterId?: string;
    /** Legacy custom range. The saved semester is the normal path. */
    semesterStart?: string;
    semesterEnd?: string;
    /** Apparatus only: set false to print the End of Sem column with blank values. */
    includeEndOfSem?: boolean;
    preparedBy?: string;
    reviewedBy?: string;
  }): Promise<Buffer> {
    const scope = params.scope === 'SEMESTER' ? 'SEMESTER' : 'MONTH';
    const kind = params.kind ?? 'ALL';
    const isApparatus = kind === 'APPARATUS';
    const includeEndOfSem = params.includeEndOfSem !== false;
    const semester = await resolveReportSemester(params);

    if ((scope === 'SEMESTER' || isApparatus) && !semester) {
      throw new ValidationError('Select a semester before exporting this report.');
    }

    if (scope === 'SEMESTER') {
      const activeSemester = semester!;
      if (activeSemester.status === 'UPCOMING') {
        throw new ConflictError(ErrorCodes.SEMESTER_NOT_STARTED, 'This semester has not started yet.');
      }

      const months = semesterMonths(activeSemester.startDate, activeSemester.endDate, {
        now: new Date(),
      });
      if (!months.length) {
        throw new ValidationError('This semester has no reportable months yet.');
      }

      const monthlyData = [];
      for (const month of months) {
        monthlyData.push(
          await this.monthlyItemSummary({
            year: month.year,
            month: month.month,
            kind,
            includeUnits: true,
            semesterId:
              activeSemester.semesterId && activeSemester.semesterId !== 'custom'
                ? activeSemester.semesterId
                : undefined,
          }),
        );
      }

      const stock = isApparatus
        ? await this.semesterItemSummary(semesterStockParams(activeSemester))
        : null;

      const wb = new ExcelJS.Workbook();
      if (isApparatus && stock) {
        buildSemesterSummaryWorksheet(wb, {
          semester: activeSemester,
          stock,
          months,
          monthlyData,
          includeEndOfSem,
          preparedBy: params.preparedBy,
          reviewedBy: params.reviewedBy,
        });
      }
      for (const data of monthlyData) {
        buildMonthlyWorksheet(wb, {
          data,
          stock: isApparatus ? stock : null,
          kind,
          semester: activeSemester,
          includeEndOfSem,
          preparedBy: params.preparedBy,
          reviewedBy: params.reviewedBy,
        });
      }
      return Buffer.from(await wb.xlsx.writeBuffer());
    }

    const data = await this.monthlyItemSummary({
      year: params.year,
      month: params.month,
      kind,
      includeUnits: true,
      semesterId:
        semester?.semesterId && semester.semesterId !== 'custom'
          ? semester.semesterId
          : undefined,
    });
    const stock = isApparatus
      ? await this.semesterItemSummary(semesterStockParams(semester!))
      : null;

    const wb = new ExcelJS.Workbook();
    buildMonthlyWorksheet(wb, {
      data,
      stock,
      kind,
      semester,
      includeEndOfSem,
      preparedBy: params.preparedBy,
      reviewedBy: params.reviewedBy,
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  },
};

/**
 * Resolve the semester for an Excel export. A saved semester wins; an explicit
 * custom range is kept for direct API callers and old tests; otherwise use the
 * semester active today so a normal export cannot silently use a calendar year.
 */
async function resolveReportSemester(params: {
  semesterId?: string;
  semesterStart?: string;
  semesterEnd?: string;
}): Promise<SemesterView | null> {
  if (params.semesterId) return SemesterService.getById(params.semesterId);

  if (params.semesterStart || params.semesterEnd) {
    if (!params.semesterStart || !params.semesterEnd) {
      throw new ValidationError('Provide both the semester start and end dates, or neither.');
    }
    const startDate = parseSemesterDate(params.semesterStart, 'start');
    const endDate = parseSemesterDate(params.semesterEnd, 'end');
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new ValidationError('Semester start and end must be valid dates');
    }
    if (endDate <= startDate) {
      throw new ValidationError('Semester end must be after the start');
    }
    return {
      semesterId: 'custom',
      term: '1ST',
      academicYear: '',
      label: 'Custom range',
      startDate,
      endDate,
      status: semesterStatus(startDate, endDate),
      createdBy: '',
    };
  }

  return SemesterService.current();
}

function semesterStockParams(semester: SemesterView): { semesterId?: string; start?: string; end?: string } {
  if (semester.semesterId && semester.semesterId !== 'custom') {
    return { semesterId: semester.semesterId };
  }
  return {
    start: dateOnlyValue(semester.startDate),
    end: dateOnlyValue(semester.endDate),
  };
}

function buildMonthlyWorksheet(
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

function buildSemesterSummaryWorksheet(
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
