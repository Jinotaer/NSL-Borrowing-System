import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { BorrowBatchModel } from '../models/BorrowBatch';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ConditionLogModel } from '../models/ConditionLog';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';

// All reports aggregate from stored records -- no hardcoded values.
export const ReportService = {
  // Totals count physical items (units) rather than catalog rows -- the lab owns
  // nine microscopes, not one "microscope" catalog. One BorrowingTransaction is
  // one physical item, so counting active transactions counts items out.
  async summary() {
    const now = new Date();
    const [equipmentAgg, apparatusAgg, active, overdue] = await Promise.all([
      EquipmentModel.aggregate<{ total: number }>([
        { $match: { active: true } },
        { $project: { total: { $size: { $ifNull: ['$units', []] } } } },
        { $group: { _id: null, total: { $sum: '$total' } } },
      ]),
      ApparatusModel.aggregate<{ total: number }>([
        { $project: { total: { $size: { $ifNull: ['$units', []] } } } },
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
          totalQty: { $sum: 1 },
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
    kind?: 'EQUIPMENT' | 'APPARATUS' | 'ALL';
    search?: string;
    /** Adds the per-unit breakdown the Excel export renders one row per item. */
    includeUnits?: boolean;
  }) {
    const currentYear = new Date().getFullYear();
    const year = params.year && !isNaN(Number(params.year)) ? Number(params.year) : currentYear;
    const month =
      params.month && !isNaN(Number(params.month)) && Number(params.month) >= 1 && Number(params.month) <= 12
        ? Number(params.month)
        : undefined;
    const kind = params.kind || 'ALL';
    const search = params.search?.trim().toLowerCase();

    // 1. Fetch catalogs based on kind filter
    const eqQuery: any = { active: true };
    const apQuery: any = {};

    const [equipmentList, apparatusList] = await Promise.all([
      kind === 'APPARATUS' ? [] : EquipmentModel.find(eqQuery).select('equipmentId code name units active').lean(),
      kind === 'EQUIPMENT' ? [] : ApparatusModel.find(apQuery).select('apparatusId code name units').lean(),
    ]);

    // 2. Fetch all transactions for this year to populate month-by-month counts
    const yearStart = new Date(year, 0, 1);
    const yearEnd = new Date(year + 1, 0, 1);

    const txns = await BorrowingTransactionModel.find({
      borrowedAt: { $gte: yearStart, $lt: yearEnd },
    }).select('item borrowedAt status expectedReturnAt').lean();

    type ItemStats = {
      timesBorrowedInPeriod: number;
      activeCount: number;
      returnedCount: number;
      overdueCount: number;
      monthlyCounts: number[];
      weeklyCounts: [number, number, number, number, number];
      totalYearBorrows: number;
    };

    const now = new Date();
    // Per-unit stats: every borrowing transaction is one physical item, so the
    // same counters that drive the catalog rollup can be kept per unit. The
    // Excel export renders one row per unit (the template's "Unit Code").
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
      stat.totalYearBorrows += 1;
      stat.monthlyCounts[tMonth - 1] += 1;

      // In selected period?
      if (month && tMonth !== month) return;

      stat.timesBorrowedInPeriod += 1;
      const day = tDate.getDate();
      // 7-day blocks: Days 1-7 (W1), 8-14 (W2), 15-21 (W3), 22-28 (W4), 29+ (W5)
      const weekIdx = day <= 7 ? 0 : day <= 14 ? 1 : day <= 21 ? 2 : day <= 28 ? 3 : 4;
      stat.weeklyCounts[weekIdx] += 1;

      if (t.status === 'ACTIVE') {
        stat.activeCount += 1;
        if (new Date(t.expectedReturnAt) < now) {
          stat.overdueCount += 1;
        }
      } else if (t.status === 'COMPLETED') {
        stat.returnedCount += 1;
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
      allItems.push({
        itemKind: 'APPARATUS',
        itemId: a.apparatusId,
        code: a.code,
        name: a.name,
        totalUnits: a.units?.length || 0,
        timesBorrowed: stat.timesBorrowedInPeriod,
        activeCount: stat.activeCount,
        returnedCount: stat.returnedCount,
        overdueCount: stat.overdueCount,
        monthlyCounts: stat.monthlyCounts,
        weeklyCounts: stat.weeklyCounts,
        totalYearBorrows: stat.totalYearBorrows,
        ...(params.includeUnits ? { units: unitRows('APPARATUS', a.units) } : {}),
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
      totalItems: totalItemsCount,
      itemsBorrowed: itemsBorrowedCount,
      totalBorrows: totalBorrowsInPeriod,
      activeLoans: activeLoansInPeriod,
      returnedLoans: returnedInPeriod,
      overdueLoans: overdueInPeriod,
      items: filtered,
    };
  },
  async monthlyItemSummaryExcel(params: {
    year?: number;
    month?: number;
    kind?: 'EQUIPMENT' | 'APPARATUS' | 'ALL';
    preparedBy?: string;
    reviewedBy?: string;
  }): Promise<Buffer> {
    const data = await this.monthlyItemSummary({
      year: params.year,
      month: params.month,
      kind: params.kind,
      includeUnits: true,
    });
    const wb = new ExcelJS.Workbook();
    const monthFullNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const monthName = data.month ? monthFullNames[data.month - 1] : '';
    const sheetTitle = data.month
      ? `Usage Frequency - ${monthName.slice(0, 3)}`
      : `Usage Frequency - ${data.year}`;

    const ws = wb.addWorksheet(sheetTitle, {
      views: [{ showGridLines: true }],
    });

    // Column definitions matching the BukSU template
    ws.columns = [
      { key: 'code', width: 16 },
      { key: 'name', width: 38 },
      { key: 'w1', width: 10 },
      { key: 'w2', width: 10 },
      { key: 'w3', width: 10 },
      { key: 'w4', width: 10 },
      { key: 'w5', width: 10 },
      { key: 'total', width: 22 },
      { key: 'remarks', width: 26 },
    ];

    // Insert University Logo (left) and Department Emblem (right) if available
    const buksuSealPath = path.join(__dirname, '../assets/buksu_seal.png');
    const nslDeptSealPath = path.join(__dirname, '../assets/nsl_dept_seal.png');
    const defaultLogoPath = path.join(__dirname, '../assets/logo.png');

    const leftImagePath = fs.existsSync(buksuSealPath)
      ? buksuSealPath
      : fs.existsSync(defaultLogoPath)
      ? defaultLogoPath
      : null;

    const rightImagePath = fs.existsSync(nslDeptSealPath)
      ? nslDeptSealPath
      : null;

    if (leftImagePath) {
      try {
        const leftImgId = wb.addImage({
          buffer: fs.readFileSync(leftImagePath) as any,
          extension: 'png',
        });
        ws.addImage(leftImgId, {
          tl: { col: 0.15, row: 0.15 },
          ext: { width: 75, height: 75 },
        });
      } catch {
        // Fallback gracefully without image
      }
    }

    if (rightImagePath) {
      try {
        const rightImgId = wb.addImage({
          buffer: fs.readFileSync(rightImagePath) as any,
          extension: 'png',
        });
        ws.addImage(rightImgId, {
          tl: { col: 7.2, row: 0.15 },
          ext: { width: 75, height: 75 },
        });
      } catch {
        // Fallback gracefully without image
      }
    }

    // Set Header Text (Rows 1 to 6)
    // Row 1: BUKIDNON STATE UNIVERSITY
    ws.mergeCells('C1:G1');
    const row1 = ws.getCell('C1');
    row1.value = 'BUKIDNON STATE UNIVERSITY';
    row1.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF000000' } };
    row1.alignment = { horizontal: 'center', vertical: 'middle' };

    // Row 2: Malaybalay City, Bukidnon 8700
    ws.mergeCells('C2:G2');
    const row2 = ws.getCell('C2');
    row2.value = 'Malaybalay City, Bukidnon 8700';
    row2.font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } };
    row2.alignment = { horizontal: 'center', vertical: 'middle' };

    // Row 3: Contact details
    ws.mergeCells('C3:G3');
    const row3 = ws.getCell('C3');
    row3.value = 'Tel (088) 813-5661 to 5663; Telefax (088) 813-2717, www.buksu.edu.ph';
    row3.font = { name: 'Arial', size: 9, color: { argb: 'FF000000' } };
    row3.alignment = { horizontal: 'center', vertical: 'middle' };

    // Row 4: Spacer
    ws.getRow(4).height = 10;

    // Row 5: Title
    ws.mergeCells('A5:I5');
    const row5 = ws.getCell('A5');
    row5.value = 'Laboratory Usage Frequency Record';
    row5.font = { name: 'Times New Roman', size: 16, bold: true, color: { argb: 'FF000000' } };
    row5.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(5).height = 24;

    // Row 6: Month
    ws.mergeCells('A6:I6');
    const row6 = ws.getCell('A6');
    row6.value = `Month: ${monthName ? `${monthName} ${data.year}` : `Full Year ${data.year}`}`;
    row6.font = { name: 'Times New Roman', size: 12, bold: true, underline: true, color: { argb: 'FF000000' } };
    row6.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(6).height = 20;

    // Row 7: Blank spacer
    ws.getRow(7).height = 10;

    // Row 8: Table Headers
    const headerRow = ws.getRow(8);
    headerRow.height = 28;
    const headerTitles = [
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

    headerRow.values = headerTitles;

    for (let c = 1; c <= 9; c++) {
      const cell = headerRow.getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF000000' },
      };
      cell.font = {
        name: 'Arial',
        size: 10,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: c === 1 || c === 2 || c === 9 ? 'left' : 'center',
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF000000' } },
        left: { style: 'thin', color: { argb: 'FF333333' } },
        bottom: { style: 'thin', color: { argb: 'FF000000' } },
        right: { style: 'thin', color: { argb: 'FF333333' } },
      };
    }

    // Data rows start at row 9. One row per physical unit: a lab that owns 60
    // equipment items gets 60 rows, not one row per catalog. Catalogs with no
    // units keep a single summary row so nothing disappears from the sheet.
    const rows = data.items.flatMap((item) => {
      const units = item.units ?? [];
      if (!units.length) {
        return [{ code: item.code, name: item.name, weeklyCounts: item.weeklyCounts }];
      }
      return units.map((unit) => ({
        code: unit.code,
        name: item.name,
        weeklyCounts: unit.weeklyCounts,
      }));
    });

    let currentRowIdx = 9;
    for (const item of rows) {
      const dataRow = ws.getRow(currentRowIdx);
      dataRow.height = 22;

      const w1 = item.weeklyCounts?.[0] ?? 0;
      const w2 = item.weeklyCounts?.[1] ?? 0;
      const w3 = item.weeklyCounts?.[2] ?? 0;
      const w4 = item.weeklyCounts?.[3] ?? 0;
      const w5 = item.weeklyCounts?.[4] ?? 0;

      dataRow.getCell(1).value = item.code;
      dataRow.getCell(1).font = { name: 'Arial', size: 10, color: { argb: 'FF0563C1' }, underline: true };
      dataRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

      dataRow.getCell(2).value = item.name;
      dataRow.getCell(2).font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } };
      dataRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };

      dataRow.getCell(3).value = w1;
      dataRow.getCell(3).font = { name: 'Arial', size: 10 };
      dataRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };

      dataRow.getCell(4).value = w2;
      dataRow.getCell(4).font = { name: 'Arial', size: 10 };
      dataRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };

      dataRow.getCell(5).value = w3;
      dataRow.getCell(5).font = { name: 'Arial', size: 10 };
      dataRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };

      dataRow.getCell(6).value = w4;
      dataRow.getCell(6).font = { name: 'Arial', size: 10 };
      dataRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };

      dataRow.getCell(7).value = w5;
      dataRow.getCell(7).font = { name: 'Arial', size: 10 };
      dataRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };

      // Total Monthly Usage formula summing C through G for this row
      dataRow.getCell(8).value = {
        formula: `SUM(C${currentRowIdx}:G${currentRowIdx})`,
        result: w1 + w2 + w3 + w4 + w5,
      };
      dataRow.getCell(8).font = { name: 'Arial', size: 10, bold: true };
      dataRow.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };

      dataRow.getCell(9).value = '';
      dataRow.getCell(9).font = { name: 'Arial', size: 10 };
      dataRow.getCell(9).alignment = { vertical: 'middle', horizontal: 'left' };

      // Border for all 9 cells in this data row
      for (let c = 1; c <= 9; c++) {
        dataRow.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FFCCCCCC' } },
          left: { style: 'thin', color: { argb: 'FFCCCCCC' } },
          bottom: { style: 'thin', color: { argb: 'FFCCCCCC' } },
          right: { style: 'thin', color: { argb: 'FFCCCCCC' } },
        };
      }

      currentRowIdx++;
    }

    // Signature footer: two side-by-side sign-off columns with equal line
    // widths. "Prepared by" is the signed-in account that generated this file
    // (resolved server-side); "Reviewed by" is typed in the export dialog.
    ws.getRow(currentRowIdx).height = 12; // spacer above the block

    const labelFont = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
    const valueFont = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
    // ExcelJS keeps borders per underlying cell, so underline every cell in the
    // merged range or only the master cell gets the signature line.
    const underline = { bottom: { style: 'thin' as const, color: { argb: 'FF000000' } } };

    const signRowIdx = currentRowIdx + 1;
    const signRow = ws.getRow(signRowIdx);
    signRow.height = 30;

    // A | B-D | E-F | G-I  ->  label | line | label | line (58 chars each)
    ws.mergeCells(`B${signRowIdx}:D${signRowIdx}`);
    ws.mergeCells(`E${signRowIdx}:F${signRowIdx}`);
    ws.mergeCells(`G${signRowIdx}:I${signRowIdx}`);

    const preparedLabel = signRow.getCell(1);
    preparedLabel.value = 'Prepared by:';
    preparedLabel.font = labelFont;
    preparedLabel.alignment = { vertical: 'middle', horizontal: 'right' };

    const preparedValue = signRow.getCell(2);
    preparedValue.value = params.preparedBy || '';
    preparedValue.font = valueFont;
    preparedValue.alignment = { vertical: 'middle', horizontal: 'center' };
    for (let c = 2; c <= 4; c++) signRow.getCell(c).border = underline;

    const reviewedLabel = signRow.getCell(5);
    reviewedLabel.value = 'Reviewed by:';
    reviewedLabel.font = labelFont;
    reviewedLabel.alignment = { vertical: 'middle', horizontal: 'right' };

    const reviewedValue = signRow.getCell(7);
    reviewedValue.value = params.reviewedBy || '';
    reviewedValue.font = valueFont;
    reviewedValue.alignment = { vertical: 'middle', horizontal: 'center' };
    for (let c = 7; c <= 9; c++) signRow.getCell(c).border = underline;

    return Buffer.from(await wb.xlsx.writeBuffer());
  },
};
