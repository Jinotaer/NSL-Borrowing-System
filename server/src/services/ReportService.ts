import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { BorrowBatchModel } from '../models/BorrowBatch';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ConditionLogModel } from '../models/ConditionLog';
import ExcelJS from 'exceljs';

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
      totalYearBorrows: number;
    };

    const now = new Date();
    const statsMap = new Map<string, ItemStats>();

    for (const t of txns) {
      if (!t.item) continue;
      const key = `${t.item.itemKind}:${t.item.itemId}`;
      let stat = statsMap.get(key);
      if (!stat) {
        stat = {
          timesBorrowedInPeriod: 0,
          activeCount: 0,
          returnedCount: 0,
          overdueCount: 0,
          monthlyCounts: Array(12).fill(0),
          totalYearBorrows: 0,
        };
        statsMap.set(key, stat);
      }

      const tDate = new Date(t.borrowedAt);
      const tMonth = tDate.getMonth() + 1; // 1..12
      stat.totalYearBorrows += 1;
      stat.monthlyCounts[tMonth - 1] += 1;

      // In selected period?
      const inPeriod = month ? tMonth === month : true;
      if (inPeriod) {
        stat.timesBorrowedInPeriod += 1;
        if (t.status === 'ACTIVE') {
          stat.activeCount += 1;
          if (new Date(t.expectedReturnAt) < now) {
            stat.overdueCount += 1;
          }
        } else if (t.status === 'COMPLETED') {
          stat.returnedCount += 1;
        }
      }
    }

    // 3. Build item summary objects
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
      totalYearBorrows: number;
    }> = [];

    for (const e of equipmentList as any[]) {
      const key = `EQUIPMENT:${e.equipmentId}`;
      const stat = statsMap.get(key) || {
        timesBorrowedInPeriod: 0,
        activeCount: 0,
        returnedCount: 0,
        overdueCount: 0,
        monthlyCounts: Array(12).fill(0),
        totalYearBorrows: 0,
      };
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
        totalYearBorrows: stat.totalYearBorrows,
      });
    }

    for (const a of apparatusList as any[]) {
      const key = `APPARATUS:${a.apparatusId}`;
      const stat = statsMap.get(key) || {
        timesBorrowedInPeriod: 0,
        activeCount: 0,
        returnedCount: 0,
        overdueCount: 0,
        monthlyCounts: Array(12).fill(0),
        totalYearBorrows: 0,
      };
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
        totalYearBorrows: stat.totalYearBorrows,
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
  }): Promise<Buffer> {
    const data = await this.monthlyItemSummary(params);
    const wb = new ExcelJS.Workbook();
    const monthNames = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const periodLabel = data.month ? `${monthNames[data.month - 1]} ${data.year}` : `Full Year ${data.year}`;
    const ws = wb.addWorksheet(`Monthly Borrowing - ${data.year}`);

    // Set columns
    ws.columns = [
      { header: 'Catalog Code', key: 'code', width: 15 },
      { header: 'Item Name', key: 'name', width: 32 },
      { header: 'Registry', key: 'kind', width: 14 },
      { header: 'Total Stock', key: 'totalUnits', width: 12 },
      { header: `Borrows (${periodLabel})`, key: 'periodBorrows', width: 18 },
      { header: 'Active (Out)', key: 'active', width: 13 },
      { header: 'Returned', key: 'returned', width: 13 },
      { header: 'Overdue', key: 'overdue', width: 13 },
      ...monthNames.map((m, i) => ({ header: m, key: `m_${i + 1}`, width: 8 })),
      { header: `Total ${data.year}`, key: 'yearTotal', width: 14 },
    ];

    // Style header row
    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F5C6E' },
    };

    for (const item of data.items) {
      const rowData: Record<string, any> = {
        code: item.code,
        name: item.name,
        kind: item.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus',
        totalUnits: item.totalUnits,
        periodBorrows: item.timesBorrowed,
        active: item.activeCount,
        returned: item.returnedCount,
        overdue: item.overdueCount,
        yearTotal: item.totalYearBorrows,
      };
      item.monthlyCounts.forEach((count, idx) => {
        rowData[`m_${idx + 1}`] = count;
      });
      ws.addRow(rowData);
    }

    return Buffer.from(await wb.xlsx.writeBuffer());
  },
};
