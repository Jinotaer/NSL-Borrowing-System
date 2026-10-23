import request from 'supertest';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { EquipmentModel } from '../src/models/Equipment';
import { ApparatusModel } from '../src/models/Apparatus';
import { InventoryMovementModel } from '../src/models/InventoryMovement';
import { BorrowingTransactionModel } from '../src/models/BorrowingTransaction';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { ReportService } from '../src/services/ReportService';
import { InventoryService } from '../src/services/InventoryService';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let token = '';

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();

  await UserModel.create({
    publicId: newId(),
    fullName: 'Reports Admin',
    idNumber: 'REP-ADMIN',
    email: 'admin@labtrack.local',
    passwordHash: await hashPassword('password123'),
    role: 'ADMIN',
    active: true,
  });

  const login = await request(app).post('/api/auth/login').send({ idNumber: 'REP-ADMIN', password: 'password123' });
  token = login.body.data.token;
});

afterAll(async () => {
  await mongoose.disconnect();
});

const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);

describe('Weekly Borrowing Report & BukSU Excel Layout', () => {
  const eqId = newId();
  const unitId = newId();
  const unitId2 = newId();
  const year = 2026;
  const month = 10; // October

  beforeAll(async () => {
    // Create an equipment catalog
    await EquipmentModel.create({
      equipmentId: eqId,
      code: 'EQG-0001',
      name: 'Compound Microscope 40-1000x',
      active: true,
      units: [
        {
          unitId,
          code: 'EQ-0001',
          status: 'AVAILABLE',
          condition: 'GOOD',
          createdAt: new Date(),
        },
        {
          unitId: unitId2,
          code: 'EQ-0002',
          status: 'AVAILABLE',
          condition: 'GOOD',
          createdAt: new Date(),
        },
      ],
    });

    // Create borrowing transactions across different weeks of October 2026
    // W1: Day 3 -> 2 borrows
    // W2: Day 10 -> 3 borrows
    // W3: Day 17 -> 1 borrow
    // W4: Day 24 -> 4 borrows
    // W5: Day 30 -> 2 borrows
    const daysAndCounts = [
      { day: 3, count: 2 },
      { day: 10, count: 3 },
      { day: 17, count: 1 },
      { day: 24, count: 4 },
      { day: 30, count: 2 },
    ];

    let seq = 1;
    for (const { day, count } of daysAndCounts) {
      for (let i = 0; i < count; i++) {
        const borrowedAt = new Date(year, month - 1, day, 10, 0, 0);
        await BorrowingTransactionModel.create({
          transactionId: `TXN-REP-${seq++}`,
          batchId: `BRW-REP-001`,
          borrower: {
            borrowerType: 'STUDENT',
            studentId: '2026-0001',
            fullName: 'Science Student',
            college: 'College of Science',
          },
          item: {
            itemKind: 'EQUIPMENT',
            itemId: eqId,
            unitId,
            code: 'EQ-0001',
            catalogCode: 'EQG-0001',
            name: 'Compound Microscope 40-1000x',
            conditionBefore: 'GOOD',
          },
          borrowedAt,
          expectedReturnAt: new Date(year, month - 1, day + 2),
          status: 'COMPLETED',
          processedBy: 'REP-ADMIN',
        });
      }
    }
  });

  it('aggregates weekly borrows into 5 distinct weeks in monthlyItemSummary', async () => {
    const summary = await ReportService.monthlyItemSummary({ year, month, kind: 'EQUIPMENT' });
    expect(summary.totalItems).toBe(1);
    const item = summary.items[0];
    expect(item.code).toBe('EQG-0001');
    expect(item.name).toBe('Compound Microscope 40-1000x');

    // Expected weekly counts: [2, 3, 1, 4, 2] = 12 total
    expect(item.weeklyCounts).toEqual([2, 3, 1, 4, 2]);
    expect(item.timesBorrowed).toBe(12);
  });

  it('returns one usage row per physical unit when includeUnits is set', async () => {
    const summary = await ReportService.monthlyItemSummary({
      year,
      month,
      kind: 'EQUIPMENT',
      includeUnits: true,
    });
    const units = summary.items[0].units ?? [];
    expect(units.map((u) => u.code)).toEqual(['EQ-0001', 'EQ-0002']);

    // All 12 borrows happened on the first unit; the second one is untouched.
    expect(units[0].weeklyCounts).toEqual([2, 3, 1, 4, 2]);
    expect(units[0].timesBorrowed).toBe(12);
    expect(units[1].weeklyCounts).toEqual([0, 0, 0, 0, 0]);
    expect(units[1].timesBorrowed).toBe(0);
  });

  it('serves weekly counts over GET /api/reports/monthly-items', async () => {
    const res = await auth(
      request(app).get('/api/reports/monthly-items').query({ year, month, kind: 'EQUIPMENT' }),
    );
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const item = res.body.data.items[0];
    expect(item.code).toBe('EQG-0001');
    expect(item.weeklyCounts).toEqual([2, 3, 1, 4, 2]);
    expect(item.timesBorrowed).toBe(12);
  });

  it('generates Excel with BukSU Laboratory Usage Frequency Record layout', async () => {
    const buf = await ReportService.monthlyItemSummaryExcel({ year, month, kind: 'EQUIPMENT' });
    expect(Buffer.isBuffer(buf)).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);

    const ws = wb.worksheets[0];
    expect(ws).toBeDefined();

    // Check institutional header text
    expect(ws.getCell('C1').value).toBe('BUKIDNON STATE UNIVERSITY');
    expect(ws.getCell('C2').value).toBe('Malaybalay City, Bukidnon 8700');
    expect(ws.getCell('A5').value).toBe('Laboratory Usage Frequency Record');
    expect(ws.getCell('A6').value).toContain('October 2026');

    // Check table headers row 8
    const row8 = ws.getRow(8);
    expect(row8.getCell(1).value).toBe('Unit Code');
    expect(row8.getCell(2).value).toBe('Item Descripton');
    expect(row8.getCell(3).value).toBe('Week 1');
    expect(row8.getCell(4).value).toBe('Week 2');
    expect(row8.getCell(5).value).toBe('Week 3');
    expect(row8.getCell(6).value).toBe('Week 4');
    expect(row8.getCell(7).value).toBe('Week 5');
    expect(row8.getCell(8).value).toBe('Total Monthly Usage');
    expect(row8.getCell(9).value).toBe('Remarks');

    // Check data rows: one row per physical unit, not per catalog
    const row9 = ws.getRow(9);
    expect(row9.getCell(1).value).toBe('EQ-0001');
    expect(row9.getCell(2).value).toBe('Compound Microscope 40-1000x');
    expect(row9.getCell(3).value).toBe(2); // Week 1
    expect(row9.getCell(4).value).toBe(3); // Week 2
    expect(row9.getCell(5).value).toBe(1); // Week 3
    expect(row9.getCell(6).value).toBe(4); // Week 4
    expect(row9.getCell(7).value).toBe(2); // Week 5
    // Total Monthly Usage formula
    const totalCellVal = row9.getCell(8).value as any;
    expect(totalCellVal.formula).toBe('SUM(C9:G9)');
    expect(totalCellVal.result).toBe(12);

    // The second unit is exported even though it was never borrowed.
    const row10 = ws.getRow(10);
    expect(row10.getCell(1).value).toBe('EQ-0002');
    expect(row10.getCell(2).value).toBe('Compound Microscope 40-1000x');
    expect(row10.getCell(3).value).toBe(0);
    expect(row10.getCell(7).value).toBe(0);
    expect((row10.getCell(8).value as any).formula).toBe('SUM(C10:G10)');
  });

  it('downloads Excel file via GET /api/reports/monthly-items/excel', async () => {
    const res = await auth(
      request(app).get('/api/reports/monthly-items/excel').query({ year, month, kind: 'EQUIPMENT' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(Number(res.headers['content-length'])).toBeGreaterThan(1000);
  });

  it('stamps the sign-off block under the table', async () => {
    const buf = await ReportService.monthlyItemSummaryExcel({
      year,
      month,
      kind: 'EQUIPMENT',
      preparedBy: 'Reports Admin',
      reviewedBy: 'Lab Supervisor',
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];

    // Data rows end at row 9, then one spacer row, then the two-column
    // sign-off block: Prepared by on the left, Reviewed by on the right.
    const signRow = ws.getRow(ws.rowCount);
    expect(signRow.getCell(1).value).toBe('Prepared by:');
    expect(signRow.getCell(2).value).toBe('Reports Admin');
    expect(signRow.getCell(5).value).toBe('Reviewed by:');
    expect(signRow.getCell(7).value).toBe('Lab Supervisor');
  });

  it('resolves Prepared by from the signed-in user and Reviewed by from the query', async () => {
    const res = await auth(
      request(app)
        .get('/api/reports/monthly-items/excel')
        .query({ year, month, kind: 'EQUIPMENT', reviewedBy: '  Lab Supervisor  ' }),
    )
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as any);
    const ws = wb.worksheets[0];
    const signRow = ws.getRow(ws.rowCount);

    // The preparer is server-resolved from the bearer token, never the client.
    expect(signRow.getCell(2).value).toBe('Reports Admin');
    expect(signRow.getCell(7).value).toBe('Lab Supervisor');
  });
});

describe('Semester item quantity report', () => {
  const apparatusId = newId();
  const groupId = newId();

  beforeAll(async () => {
    const opening = new Date('2026-01-15T08:00:00.000Z');
    await ApparatusModel.create({
      apparatusId,
      code: 'APPG-0100',
      categoryId: 'cat-semester',
      category: 'Chemistry',
      trackingMethod: 'QUANTITY',
      name: 'Semester Beaker Set',
      group: {
        groupId,
        code: 'CA-0100',
        quantities: {
          pending: 0, available: 8, borrowed: 0, damaged: 1,
          maintenance: 0, missing: 1, retired: 0,
        },
        openingVerifiedAt: opening,
        openingVerifiedBy: 'REP-ADMIN',
        semesterSnapshots: [],
        createdAt: opening,
        updatedAt: opening,
      },
    });

    await InventoryMovementModel.create([
      {
        movementId: newId(), itemKind: 'APPARATUS', itemId: apparatusId, unitId: groupId,
        type: 'INITIAL_STOCK', quantity: 10, quantityDelta: 10,
        toBucket: 'available', reason: 'Opening count',
        performedBy: 'REP-ADMIN', timestamp: opening,
      },
      {
        movementId: newId(), itemKind: 'APPARATUS', itemId: apparatusId, unitId: groupId,
        type: 'BORROW', quantity: 4, quantityDelta: -4,
        fromBucket: 'available', toBucket: 'borrowed', transactionId: 'TXN-09999',
        performedBy: 'REP-ADMIN', timestamp: new Date('2026-02-05T09:00:00.000Z'),
      },
      {
        movementId: newId(), itemKind: 'APPARATUS', itemId: apparatusId, unitId: groupId,
        type: 'RETURN', quantity: 2, quantityDelta: 2,
        fromBucket: 'borrowed', toBucket: 'available', transactionId: 'TXN-09999',
        performedBy: 'REP-ADMIN', timestamp: new Date('2026-02-10T09:00:00.000Z'),
      },
      {
        movementId: newId(), itemKind: 'APPARATUS', itemId: apparatusId, unitId: groupId,
        type: 'DAMAGED', quantity: 1, quantityDelta: 0,
        fromBucket: 'borrowed', toBucket: 'damaged', transactionId: 'TXN-09999',
        performedBy: 'REP-ADMIN', timestamp: new Date('2026-02-15T09:00:00.000Z'),
      },
      {
        movementId: newId(), itemKind: 'APPARATUS', itemId: apparatusId, unitId: groupId,
        type: 'LOST', quantity: 1, quantityDelta: -1,
        fromBucket: 'borrowed', toBucket: 'missing', transactionId: 'TXN-09999',
        performedBy: 'REP-ADMIN', timestamp: new Date('2026-02-20T09:00:00.000Z'),
      },
    ]);
  });

  it('replays the opening and closing balance instead of copying today’s count', async () => {
    const data = await ReportService.semesterItemSummary({
      start: '2026-02-01',
      end: '2026-02-28',
      search: 'Semester Beaker',
    });

    expect(data.totalGroups).toBe(1);
    expect(data.items[0]).toMatchObject({
      itemKind: 'APPARATUS',
      itemId: apparatusId,
      unitId: groupId,
      code: 'CA-0100',
      catalogCode: 'APPG-0100',
      name: 'Semester Beaker Set',
      category: 'Chemistry',
      // Ten pieces existed on 1 February; one was lost during the month.
      startQuantity: 10,
      endQuantity: 9,
      startAvailable: 10,
      endAvailable: 8,
      currentQuantity: 9,
      borrowedQuantity: 4,
      returnedQuantity: 2,
      damagedQuantity: 1,
      missingQuantity: 1,
      status: 'LOST',
    });
    expect(data.items[0].periodCounts).toEqual([4, 0, 0, 0, 0]);
    expect(data).toMatchObject({
      periodLabels: ['Weeks 1-7', 'Weeks 8-14', 'Weeks 15-21', 'Weeks 22-28', 'Weeks 29-end'],
      totalStart: 10,
      totalEnd: 9,
      totalBorrowed: 4,
      totalReturned: 2,
      totalDamaged: 1,
      totalMissing: 1,
    });
  });

  it('defaults a date-only end to the whole day and searches code, category and name', async () => {
    const byCategory = await ReportService.semesterItemSummary({
      start: '2026-02-01', end: '2026-02-20', search: 'chemistry',
    });
    expect(byCategory.items).toHaveLength(1);
    // Date-only values cover the whole local day, not UTC midnight to UTC
    // midnight. That keeps early-morning movements inside the selected range.
    expect(new Date(byCategory.start).getTime()).toBe(new Date(2026, 1, 1).getTime());
    expect(new Date(byCategory.end).getTime()).toBe(new Date(2026, 1, 20, 23, 59, 59, 999).getTime());
    // The LOST movement happened at 09:00 on 20 February and is included even
    // though the end was sent as a date without a time.
    expect(byCategory.items[0].missingQuantity).toBe(1);
    expect(byCategory.items[0].endQuantity).toBe(9);

    const byCode = await ReportService.semesterItemSummary({ search: ' CA-0100 ' });
    expect(byCode.items).toHaveLength(1);

    const other = await ReportService.semesterItemSummary({ search: 'not-a-real-group' });
    expect(other.items).toHaveLength(0);
    expect(other.totalGroups).toBe(0);
    expect(other.totalStart).toBe(0);
  });

  it('serves the semester report to staff over the API', async () => {
    const r = await auth(request(app).get('/api/reports/semester-items').query({
      start: '2026-02-01', end: '2026-02-28', search: 'Semester Beaker',
    }));
    expect(r.status).toBe(200);
    expect(r.body.data.totalStart).toBe(10);
    expect(r.body.data.totalEnd).toBe(9);
    expect(r.body.data.items[0].code).toBe('CA-0100');
  });

  it('excludes missing pieces from physical stock totals', async () => {
    const [summary, overview] = await Promise.all([
      ReportService.summary(),
      InventoryService.overview(),
    ]);
    // Eight available plus one damaged remain on hand; the missing beaker is
    // still reported in the movement ledger but is no longer physical stock.
    expect(summary.totalApparatus).toBe(9);
    expect(overview.totalApparatus).toBe(9);
  });
});

describe('Apparatus monthly borrowing frequency', () => {
  const apparatusId = newId();
  const groupId = newId();
  const year = 2026;
  const month = 10;

  beforeAll(async () => {
    await ApparatusModel.create({
      apparatusId,
      code: 'APPG-0300',
      categoryId: 'cat-monthly-frequency',
      category: 'Chemistry',
      trackingMethod: 'QUANTITY',
      name: 'Monthly Frequency Beakers',
      group: {
        groupId,
        code: 'CA-0300',
        quantities: {
          pending: 0,
          available: 92,
          borrowed: 8,
          damaged: 0,
          maintenance: 0,
          missing: 0,
          retired: 0,
        },
        openingVerifiedAt: new Date('2026-01-15T08:00:00.000Z'),
        openingVerifiedBy: 'REP-ADMIN',
        semesterSnapshots: [],
        createdAt: new Date('2026-01-15T08:00:00.000Z'),
        updatedAt: new Date('2026-01-15T08:00:00.000Z'),
      },
    });

    await BorrowingTransactionModel.create([
      {
        transactionId: 'TXN-FREQ-1',
        batchId: 'BRW-FREQ-1',
        borrower: {
          borrowerType: 'STUDENT',
          studentId: '2026-0002',
          fullName: 'Frequency Student',
          college: 'College of Science',
        },
        item: {
          itemKind: 'APPARATUS',
          itemId: apparatusId,
          unitId: groupId,
          code: 'CA-0300',
          catalogCode: 'APPG-0300',
          name: 'Monthly Frequency Beakers',
          quantity: 5,
          returnedQuantity: 5,
          conditionBefore: 'GOOD',
        },
        borrowedAt: new Date(year, month - 1, 3, 10, 0, 0),
        expectedReturnAt: new Date(year, month - 1, 5, 10, 0, 0),
        status: 'COMPLETED',
        processedBy: 'REP-ADMIN',
      },
      {
        transactionId: 'TXN-FREQ-2',
        batchId: 'BRW-FREQ-2',
        borrower: {
          borrowerType: 'STUDENT',
          studentId: '2026-0003',
          fullName: 'Frequency Student 2',
          college: 'College of Science',
        },
        item: {
          itemKind: 'APPARATUS',
          itemId: apparatusId,
          unitId: groupId,
          code: 'CA-0300',
          catalogCode: 'APPG-0300',
          name: 'Monthly Frequency Beakers',
          quantity: 3,
          returnedQuantity: 1,
          conditionBefore: 'GOOD',
        },
        borrowedAt: new Date(year, month - 1, 10, 10, 0, 0),
        expectedReturnAt: new Date(year, month - 1, 12, 10, 0, 0),
        status: 'ACTIVE',
        processedBy: 'REP-ADMIN',
      },
    ]);
  });

  it('counts borrow transactions, not apparatus pieces', async () => {
    const summary = await ReportService.monthlyItemSummary({
      year,
      month,
      kind: 'APPARATUS',
    });
    const item = summary.items.find((row) => row.itemId === apparatusId);
    expect(item).toBeDefined();
    expect(item!.timesBorrowed).toBe(2);
    expect(item!.weeklyCounts).toEqual([1, 1, 0, 0, 0]);
    expect(item!.monthlyCounts[9]).toBe(2);
    expect(item!.totalYearBorrows).toBe(2);
    // Stock-state counters remain pieces: 3 borrowed less 1 returned = 2 out.
    expect(item!.activeCount).toBe(2);
    expect(item!.returnedCount).toBe(5);
  });

  it('carries transaction counts into the per-group export row', async () => {
    const summary = await ReportService.monthlyItemSummary({
      year,
      month,
      kind: 'APPARATUS',
      includeUnits: true,
    });
    const item = summary.items.find((row) => row.itemId === apparatusId);
    expect(item?.units).toHaveLength(1);
    expect(item!.units![0].timesBorrowed).toBe(2);
    expect(item!.units![0].weeklyCounts).toEqual([1, 1, 0, 0, 0]);
  });

  it('writes transaction counts and semester stock into the apparatus Excel rows', async () => {
    const buf = await ReportService.monthlyItemSummaryExcel({
      year,
      month,
      kind: 'APPARATUS',
      semesterStart: '2026-02-01',
      semesterEnd: '2026-02-28',
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];

    // The apparatus workbook keeps the same month row but adds a semester
    // range line in the old spacer row; the table still starts at row 8/9.
    const semesterLine = String(ws.getCell('A7').value);
    expect(semesterLine).toContain('Start of Semester: February 1, 2026');
    expect(semesterLine).toContain('End of Semester: February 28, 2026');

    const headers = ws.getRow(8);
    expect(headers.getCell(3).value).toBe('Week 1');
    expect(headers.getCell(4).value).toBe('Week 2');
    expect(headers.getCell(5).value).toBe('Week 3');
    expect(headers.getCell(6).value).toBe('Week 4');
    expect(headers.getCell(7).value).toBe('Week 5');
    expect(headers.getCell(8).value).toBe('Total Monthly Usage');
    // Semester stock sits immediately before Remarks.
    expect(headers.getCell(9).value).toBe('Start of Sem');
    expect(headers.getCell(10).value).toBe('End of Sem');
    expect(headers.getCell(11).value).toBe('Remarks');

    const findRow = (code: string) => {
      for (let rowNumber = 9; rowNumber <= ws.rowCount; rowNumber += 1) {
        if (ws.getRow(rowNumber).getCell(1).value === code) return ws.getRow(rowNumber);
      }
      return null;
    };

    const target = findRow('CA-0300');
    expect(target).not.toBeNull();
    const targetRowNumber = target!.number;
    expect(target!.getCell(3).value).toBe(1);
    expect(target!.getCell(4).value).toBe(1);
    expect(target!.getCell(5).value).toBe(0);
    expect(target!.getCell(6).value).toBe(0);
    expect(target!.getCell(7).value).toBe(0);
    const total = target!.getCell(8).value as any;
    expect(total.formula).toBe(`SUM(C${targetRowNumber}:G${targetRowNumber})`);
    expect(total.result).toBe(2);
    expect(target!.getCell(9).value).toBe(0);
    expect(target!.getCell(10).value).toBe(0);

    // CA-0100 comes from the semester describe above and has real opening and
    // closing movements, so the semester columns are not just blanks.
    const semesterTarget = findRow('CA-0100');
    expect(semesterTarget).not.toBeNull();
    expect(semesterTarget!.getCell(9).value).toBe(10);
    expect(semesterTarget!.getCell(10).value).toBe(9);
  });

  it('serves the apparatus Excel with semester columns over the API', async () => {
    const res = await auth(
      request(app)
        .get('/api/reports/monthly-items/excel')
        .query({
          year,
          month,
          kind: 'APPARATUS',
          semesterStart: '2026-02-01',
          semesterEnd: '2026-02-28',
        }),
    )
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as any);
    const ws = wb.worksheets[0];
    expect(ws.getRow(8).getCell(9).value).toBe('Start of Sem');
    expect(ws.getRow(8).getCell(10).value).toBe('End of Sem');
    expect(ws.getRow(8).getCell(11).value).toBe('Remarks');
    const semesterLine = String(ws.getCell('A7').value);
    expect(semesterLine).toContain('February 1, 2026');
    expect(semesterLine).toContain('February 28, 2026');
  });

  it('rejects an inverted semester range', async () => {
    const res = await auth(
      request(app)
        .get('/api/reports/monthly-items/excel')
        .query({
          year,
          month,
          kind: 'APPARATUS',
          semesterStart: '2026-02-28',
          semesterEnd: '2026-02-01',
        }),
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
