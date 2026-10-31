import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ChemicalModel } from '../models/Chemical';
import { ChemicalTransactionModel } from '../models/ChemicalTransaction';
import { fromMilli } from '../utils/amounts';
import { emptyQuantities, groupStatus, totalQuantity } from '../models/apparatusGroup';
import { ConflictError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { SemesterService } from '../services/SemesterService';
import type { SemesterView } from '../services/SemesterService';
import { clipMonthToSemester } from '../utils/semester';

export async function monthlyItemSummary(params: {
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
    return chemicalMonthlySummary({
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
}

/**
 * Chemical usage for the same monthly/weekly buckets as equipment. Amounts
 * are in each item's own base unit (mL or g), so top-level totals mix units
 * and are informational only; the UI hides them for chemicals.
 */
export async function chemicalMonthlySummary(params: {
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
}
