import request from 'supertest';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { SemesterModel } from '../src/models/Semester';
import { ChemicalModel } from '../src/models/Chemical';
import { ChemicalTransactionModel } from '../src/models/ChemicalTransaction';
import { ReportService } from '../src/services/ReportService';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

// Chemicals are consumables: stock is one pooled balance, usage is one-way, and
// every change is a CHT ledger entry. The tests below cover the amount math,
// all-or-nothing receipts, the scanner branch, and the weekly report/export.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let adminToken = '';
let staffToken = '';
let adminId = '';
let semesterId = '';

const now = new Date();
const year = now.getFullYear();
const month = now.getMonth() + 1;

const asAdmin = (r: request.Test) => r.set('Authorization', `Bearer ${adminToken}`);
const asStaff = (r: request.Test) => r.set('Authorization', `Bearer ${staffToken}`);

async function login(idNumber: string) {
  const r = await request(app).post('/api/auth/login').send({ idNumber, password: 'password123' });
  return r.body.data.token as string;
}

async function register(body: Record<string, unknown>) {
  const r = await asStaff(request(app).post('/api/chemicals')).send(body);
  expect(r.status).toBe(201);
  return r.body.data;
}

async function use(body: Record<string, unknown>) {
  return asStaff(request(app).post('/api/chemical-usages')).send(body);
}

const borrower = {
  borrowerType: 'STUDENT',
  studentId: '2026-0001',
  fullName: 'Science Student',
  course: 'BS Chemistry',
  yearLevel: '3rd Year',
  college: 'College of Science',
};

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();

  adminId = newId();
  await UserModel.create({
    publicId: adminId,
    fullName: 'Chemical Admin',
    idNumber: 'CHM-ADMIN',
    email: 'admin@labtrack.local',
    passwordHash: await hashPassword('password123'),
    role: 'ADMIN',
    active: true,
  });
  await UserModel.create({
    publicId: newId(),
    fullName: 'Chemical Staff',
    idNumber: 'CHM-STAFF',
    email: 'staff@labtrack.local',
    passwordHash: await hashPassword('password123'),
    role: 'STAFF',
    active: true,
  });

  adminToken = await login('CHM-ADMIN');
  staffToken = await login('CHM-STAFF');

  // Usage needs an active semester; receiving and adjusting must not.
  semesterId = newId();
  await SemesterModel.create({
    semesterId,
    term: '1ST',
    academicYear: `${year}-${year + 1}`,
    label: `${year}-${year + 1} First Semester`,
    startDate: new Date(year, 0, 1),
    endDate: new Date(year, 11, 31),
    createdBy: adminId,
  });
});

afterAll(async () => {
  await mongoose.disconnect();
});

describe('Chemical registry and stock math', () => {
  it('registers a liquid as package count × package size and writes the opening ledger', async () => {
    const chemical = await register({
      name: 'Hydrochloric Acid',
      specification: '0.1 M',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 0.5,
      packageCount: 2,
    });

    expect(chemical.code).toMatch(/^CHM-\d{4}$/);
    expect(chemical.unit).toBe('ML');
    expect(chemical.remainingAmount).toBe(1);
    expect(chemical.approximatePackages).toBe(2);

    const ledger = await ChemicalTransactionModel.findOne({ type: 'RECEIVE' }).lean();
    expect(ledger).not.toBeNull();
    expect(ledger!.transactionId).toMatch(/^CHT-\d{5}$/);
    expect(ledger!.lines[0].amountMilli).toBe(1000);
    expect(ledger!.reason).toBe('Opening stock');
  });

  it('registers a powder in grams and deducts exactly the entered amount', async () => {
    const chemical = await register({
      name: 'Sodium Chloride',
      form: 'POWDER',
      packageLabel: 'Pack',
      packageSize: 250,
      packageCount: 2,
    });
    expect(chemical.unit).toBe('G');
    expect(chemical.remainingAmount).toBe(500);

    const r = await use({
      borrower,
      items: [{ chemicalId: chemical.chemicalId, amount: 12.345 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.lines[0].amount).toBe(12.345);
    expect(r.body.data.lines[0].balanceAfter).toBe(487.655);

    const fresh = await ChemicalModel.findOne({ chemicalId: chemical.chemicalId }).lean();
    expect(fresh!.remainingMilli).toBe(487_655);
  });

  it('lists one row per chemical usage line, with line-level search and paging', async () => {
    const alpha = await register({
      name: 'Pagination Reagent Alpha',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });
    const beta = await register({
      name: 'Pagination Reagent Beta',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });

    const receipt = await use({
      borrower,
      purpose: 'Line listing test',
      items: [
        { chemicalId: alpha.chemicalId, amount: 5 },
        { chemicalId: beta.chemicalId, amount: 7 },
      ],
    });
    expect(receipt.status).toBe(201);
    const receiptId = receipt.body.data.transactionId;

    const first = await asStaff(request(app).get('/api/chemical-usages')).query({
      search: 'Pagination Reagent',
      page: 1,
      limit: 1,
    });
    expect(first.status).toBe(200);
    expect(first.body.pagination).toMatchObject({ page: 1, limit: 1, total: 2, pages: 2 });
    expect(first.body.data).toHaveLength(1);
    expect(first.body.data[0].transactionId).toBe(receiptId);
    expect(first.body.data[0].lines).toHaveLength(1);

    const second = await asStaff(request(app).get('/api/chemical-usages')).query({
      search: 'Pagination Reagent',
      page: 2,
      limit: 1,
    });
    expect(second.body.data).toHaveLength(1);
    const listed = [...first.body.data, ...second.body.data]
      .map((row: any) => row.lines[0].chemicalId)
      .sort();
    expect(listed).toEqual([alpha.chemicalId, beta.chemicalId].sort());

    const onlyAlpha = await asStaff(request(app).get('/api/chemical-usages')).query({
      search: 'Pagination Reagent Alpha',
    });
    expect(onlyAlpha.body.pagination.total).toBe(1);
    expect(onlyAlpha.body.data[0].lines[0]).toMatchObject({ chemicalId: alpha.chemicalId, name: 'Pagination Reagent Alpha' });
  });

  it('rejects a third decimal place instead of silently rounding it', async () => {
    const r = await asStaff(request(app).post('/api/chemicals')).send({
      name: 'Bad Precision',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 0.0005,
      packageCount: 1,
    });
    expect(r.status).toBe(400);
  });

  it('receives more stock and records an IN adjustment with its reason', async () => {
    const chemical = await register({
      name: 'Ethanol',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 500,
      packageCount: 1,
    });

    const receive = await asStaff(
      request(app).post(`/api/chemicals/${chemical.chemicalId}/receive`),
    ).send({ packageCount: 1, packageSize: 250, notes: 'Supplier delivery' });
    expect(receive.status).toBe(201);
    expect(receive.body.data.chemical.remainingAmount).toBe(750);
    expect(receive.body.data.chemical.packageSize).toBe(250);
    expect(receive.body.data.chemical.approximatePackages).toBe(3);

    const adjust = await asStaff(
      request(app).post(`/api/chemicals/${chemical.chemicalId}/adjust`),
    ).send({ direction: 'OUT', amount: 50, reason: 'Spillage during transfer' });
    expect(adjust.status).toBe(200);
    expect(adjust.body.data.chemical.remainingAmount).toBe(700);
    expect(adjust.body.data.transaction.type).toBe('ADJUST');
    expect(adjust.body.data.transaction.reason).toBe('Spillage during transfer');

    const overdraw = await asStaff(
      request(app).post(`/api/chemicals/${chemical.chemicalId}/adjust`),
    ).send({ direction: 'OUT', amount: 1000, reason: 'Correction' });
    expect(overdraw.status).toBe(409);
    expect(overdraw.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('resolves a chemical barcode but refuses it at the returns desk', async () => {
    const chemical = await register({
      name: 'Barcode Reagent',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });

    const lookup = await asStaff(request(app).get(`/api/inventory/barcode/${chemical.code}`));
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.kind).toBe('CHEMICAL');
    expect(lookup.body.data.chemical.code).toBe(chemical.code);
    expect(lookup.body.data.borrowable).toBe(false);

    const returns = await asStaff(request(app).get(`/api/borrowings/return-lookup/${chemical.code}`));
    expect(returns.status).toBe(400);
    expect(returns.body.error.code).toBe('INVALID_BARCODE');
    expect(returns.body.error.message).toMatch(/chemical/i);
  });

  it('archives a chemical (ADMIN only), stops usage, and restores it', async () => {
    const chemical = await register({
      name: 'Archive Reagent',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });

    const staffAttempt = await asStaff(
      request(app).patch(`/api/chemicals/${chemical.chemicalId}/archive`),
    );
    expect(staffAttempt.status).toBe(403);

    const archived = await asAdmin(
      request(app).patch(`/api/chemicals/${chemical.chemicalId}/archive`),
    );
    expect(archived.status).toBe(200);
    expect(archived.body.data.active).toBe(false);

    const r = await use({
      borrower,
      items: [{ chemicalId: chemical.chemicalId, amount: 1 }],
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CHEMICAL_INACTIVE');

    const staffRestore = await asStaff(
      request(app).patch(`/api/chemicals/${chemical.chemicalId}/restore`),
    );
    expect(staffRestore.status).toBe(403);

    const restored = await asAdmin(
      request(app).patch(`/api/chemicals/${chemical.chemicalId}/restore`),
    );
    expect(restored.status).toBe(200);
    expect(restored.body.data.active).toBe(true);
    expect(restored.body.data.archivedAt).toBeUndefined();

    const afterRestore = await use({
      borrower,
      items: [{ chemicalId: chemical.chemicalId, amount: 1 }],
    });
    expect(afterRestore.status).toBe(201);
  });
});

describe('Chemical usage receipts', () => {
  it('records several chemicals under one receipt and deducts each line', async () => {
    const a = await register({
      name: 'Receipt Acid',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 500,
      packageCount: 1,
    });
    const b = await register({
      name: 'Receipt Base',
      form: 'POWDER',
      packageLabel: 'Jar',
      packageSize: 100,
      packageCount: 1,
    });

    const r = await use({
      borrower,
      purpose: 'Organic Chemistry laboratory',
      items: [
        { chemicalId: a.chemicalId, amount: 25.5 },
        { chemicalId: b.chemicalId, amount: 5 },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.type).toBe('USE');
    expect(r.body.data.transactionId).toMatch(/^CHT-\d{5}$/);
    expect(r.body.data.lines).toHaveLength(2);
    expect(r.body.data.borrower.studentId).toBe('2026-0001');
    expect(r.body.data.purpose).toBe('Organic Chemistry laboratory');

    const freshA = await ChemicalModel.findOne({ chemicalId: a.chemicalId }).lean();
    const freshB = await ChemicalModel.findOne({ chemicalId: b.chemicalId }).lean();
    expect(freshA!.remainingMilli).toBe(474_500);
    expect(freshB!.remainingMilli).toBe(95_000);

    const receipts = await ChemicalTransactionModel.countDocuments({ type: 'USE' });
    expect(receipts).toBeGreaterThan(0);
  });

  it('rolls the whole receipt back when any line overdraws stock', async () => {
    const enough = await register({
      name: 'Rollback Enough',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });
    const scarce = await register({
      name: 'Rollback Scarce',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 1,
      packageCount: 1,
    });

    const before = await ChemicalTransactionModel.countDocuments({ type: 'USE' });
    const r = await use({
      borrower,
      items: [
        { chemicalId: enough.chemicalId, amount: 10 },
        { chemicalId: scarce.chemicalId, amount: 2 },
      ],
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');

    const freshEnough = await ChemicalModel.findOne({ chemicalId: enough.chemicalId }).lean();
    expect(freshEnough!.remainingMilli).toBe(100_000);
    const after = await ChemicalTransactionModel.countDocuments({ type: 'USE' });
    expect(after).toBe(before);
  });

  it('does not let two simultaneous receipts take the same last millilitres', async () => {
    const chemical = await register({
      name: 'Concurrency Reagent',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });

    const [first, second] = await Promise.all([
      use({ borrower, items: [{ chemicalId: chemical.chemicalId, amount: 80 }] }),
      use({ borrower, items: [{ chemicalId: chemical.chemicalId, amount: 80 }] }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);

    const fresh = await ChemicalModel.findOne({ chemicalId: chemical.chemicalId }).lean();
    expect(fresh!.remainingMilli).toBe(20_000);
  });
});

describe('Chemical usage through borrowing checkout', () => {
  const borrow = (body: Record<string, unknown>) =>
    asStaff(request(app).post('/api/borrowings')).send(body);

  it('checks out chemicals without a due date and without a borrow batch', async () => {
    const chemical = await register({
      name: 'Checkout Reagent',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 80,
      packageCount: 1,
    });
    const before = await ChemicalTransactionModel.countDocuments({ type: 'USE' });

    const r = await borrow({
      borrower,
      items: [{ itemKind: 'CHEMICAL', chemicalId: chemical.chemicalId, amount: 12.5 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.batch).toBeNull();
    expect(r.body.data.transactions).toEqual([]);
    expect(r.body.data.chemicalUsage.transactionId).toMatch(/^CHT-\d{5}$/);
    expect(r.body.data.chemicalUsage.lines[0].amount).toBe(12.5);
    expect(r.body.data.chemicalUsage.lines[0].code).toBe(chemical.code);

    const fresh = await ChemicalModel.findOne({ chemicalId: chemical.chemicalId }).lean();
    expect(fresh!.remainingMilli).toBe(67_500);
    expect(await ChemicalTransactionModel.countDocuments({ type: 'USE' })).toBe(before + 1);
  });

  it('records equipment and chemicals in one checkout', async () => {
    const equipment = await asAdmin(request(app).post('/api/equipment')).send({
      name: 'Mixed Checkout Microscope',
      initialUnit: { serialNumber: 'MIXED-001' },
    });
    expect(equipment.status).toBe(201);
    const catalog = equipment.body.data;
    const unit = catalog.units[0];

    const chemical = await register({
      name: 'Mixed Checkout Reagent',
      form: 'POWDER',
      packageLabel: 'Jar',
      packageSize: 100,
      packageCount: 1,
    });

    const r = await borrow({
      borrower,
      items: [
        {
          itemKind: 'EQUIPMENT',
          itemId: catalog.equipmentId,
          unitId: unit.unitId,
          conditionBefore: 'GOOD',
        },
        { itemKind: 'CHEMICAL', chemicalId: chemical.chemicalId, amount: 5 },
      ],
      expectedReturnAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    expect(r.status).toBe(201);
    expect(r.body.data.batch.batchId).toMatch(/^BRW-\d{5}$/);
    expect(r.body.data.batch.itemCount).toBe(1);
    expect(r.body.data.transactions).toHaveLength(1);
    expect(r.body.data.chemicalUsage.lines[0].amount).toBe(5);

    const fresh = await ChemicalModel.findOne({ chemicalId: chemical.chemicalId }).lean();
    expect(fresh!.remainingMilli).toBe(95_000);
  });

  it('requires a due date only when the checkout has lendable items', async () => {
    const equipment = await asAdmin(request(app).post('/api/equipment')).send({
      name: 'No Due Date Microscope',
      initialUnit: { serialNumber: 'NODUE-001' },
    });
    expect(equipment.status).toBe(201);
    const catalog = equipment.body.data;
    const unit = catalog.units[0];

    const r = await borrow({
      borrower,
      items: [{
        itemKind: 'EQUIPMENT',
        itemId: catalog.equipmentId,
        unitId: unit.unitId,
        conditionBefore: 'GOOD',
      }],
    });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rolls back the whole checkout when a chemical line overdraws stock', async () => {
    const enough = await register({
      name: 'Checkout Enough',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });
    const scarce = await register({
      name: 'Checkout Scarce',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 1,
      packageCount: 1,
    });
    const before = await ChemicalTransactionModel.countDocuments({ type: 'USE' });

    const r = await borrow({
      borrower,
      items: [
        { itemKind: 'CHEMICAL', chemicalId: enough.chemicalId, amount: 10 },
        { itemKind: 'CHEMICAL', chemicalId: scarce.chemicalId, amount: 2 },
      ],
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await ChemicalTransactionModel.countDocuments({ type: 'USE' })).toBe(before);

    const fresh = await ChemicalModel.findOne({ chemicalId: enough.chemicalId }).lean();
    expect(fresh!.remainingMilli).toBe(100_000);
  });
});

describe('Chemical usage report and Excel export', () => {
  let activeChemical: any;
  let archivedChemical: any;
  let unusedChemical: any;

  beforeAll(async () => {
    activeChemical = await register({
      name: 'ReportChem Titration Acid',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 500,
      packageCount: 2,
    });
    archivedChemical = await asStaff(
      request(app).post('/api/chemicals'),
    ).send({
      name: 'ReportChem Archived Indicator',
      form: 'POWDER',
      packageLabel: 'Pack',
      packageSize: 50,
      packageCount: 1,
    });
    archivedChemical = archivedChemical.body.data;
    await asAdmin(request(app).patch(`/api/chemicals/${archivedChemical.chemicalId}/archive`));
    unusedChemical = await register({
      name: 'ReportChem Unused Reagent',
      form: 'LIQUID',
      packageLabel: 'Bottle',
      packageSize: 100,
      packageCount: 1,
    });

    const days = [
      { day: 3, amountMilli: 10_000 },
      { day: 10, amountMilli: 20_000 },
      { day: 17, amountMilli: 30_000 },
      { day: 24, amountMilli: 40_000 },
      { day: 29, amountMilli: 50_000 },
    ];
    let seq = 0;
    for (const { day, amountMilli } of days) {
      seq += 1;
      await ChemicalTransactionModel.create({
        transactionId: `CHT-REP-${String(seq).padStart(5, '0')}`,
        type: 'USE',
        borrower,
        lines: [
          {
            chemicalId: activeChemical.chemicalId,
            code: activeChemical.code,
            name: activeChemical.name,
            form: activeChemical.form,
            unit: activeChemical.unit,
            amountMilli,
            direction: 'OUT',
            balanceBeforeMilli: 1_000_000 - amountMilli,
            balanceAfterMilli: 1_000_000,
          },
        ],
        processedBy: adminId,
        timestamp: new Date(year, month - 1, day, 10, 0, 0),
      });
    }

    // Archived after being used in the period: it must still appear.
    await ChemicalTransactionModel.create({
      transactionId: 'CHT-REP-00006',
      type: 'USE',
      borrower,
      lines: [
        {
          chemicalId: archivedChemical.chemicalId,
          code: archivedChemical.code,
          name: archivedChemical.name,
          form: archivedChemical.form,
          unit: archivedChemical.unit,
          amountMilli: 5_000,
          direction: 'OUT',
          balanceBeforeMilli: 50_000,
          balanceAfterMilli: 45_000,
        },
      ],
      processedBy: adminId,
      timestamp: new Date(year, month - 1, 15, 10, 0, 0),
    });
  });

  it('buckets amounts into weeks and keeps archived-with-usage and zero-usage items', async () => {
    const summary = await ReportService.monthlyItemSummary({
      year,
      month,
      kind: 'CHEMICAL',
      search: 'ReportChem',
    });

    const byCode = new Map(summary.items.map((item: any) => [item.code, item]));
    const used = byCode.get(activeChemical.code) as any;
    expect(used).toBeDefined();
    expect(used.unit).toBe('ML');
    expect(used.weeklyCounts).toEqual([10, 20, 30, 40, 50]);
    expect(used.timesBorrowed).toBe(150);
    expect(used.totalUnits).toBe(1000);
    expect(used.monthlyCounts[month - 1]).toBe(150);

    const archived = byCode.get(archivedChemical.code) as any;
    expect(archived).toBeDefined();
    expect(archived.timesBorrowed).toBe(5);

    const unused = byCode.get(unusedChemical.code) as any;
    expect(unused).toBeDefined();
    expect(unused.timesBorrowed).toBe(0);
    expect(unused.weeklyCounts).toEqual([0, 0, 0, 0, 0]);
  });

  it('serves the chemical monthly report and Excel over the API', async () => {
    const report = await asStaff(
      request(app).get('/api/reports/monthly-items').query({
        year,
        month,
        kind: 'CHEMICAL',
        search: 'ReportChem',
      }),
    );
    expect(report.status).toBe(200);
    expect(report.body.data.items.map((item: any) => item.code)).toContain(
      activeChemical.code,
    );

    const excel = await asStaff(
      request(app).get('/api/reports/monthly-items/excel').query({
        year,
        month,
        kind: 'CHEMICAL',
        scope: 'MONTH',
        semesterId,
      }),
    );
    expect(excel.status).toBe(200);
    expect(excel.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(Number(excel.headers['content-length'])).toBeGreaterThan(1000);
  });

  it('exports the chemical usage sheet with the same nine columns and a unit suffix', async () => {
    const buf = await ReportService.monthlyItemSummaryExcel({
      year,
      month,
      kind: 'CHEMICAL',
      scope: 'MONTH',
      semesterId,
      preparedBy: 'Chemical Admin',
      reviewedBy: 'Reviewer',
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];

    expect(ws.getCell('A5').value).toBe('Chemical Usage Frequency Record');
    expect(ws.getCell('A8').value).toBe('Unit Code');
    expect(ws.getCell('H8').value).toBe('Total Monthly Usage');
    expect(ws.getCell('I8').value).toBe('Remarks');

    let usedRow = 0;
    for (let row = 9; row <= ws.rowCount; row++) {
      if (ws.getCell(`A${row}`).value === activeChemical.code) {
        usedRow = row;
        break;
      }
    }
    expect(usedRow).toBeGreaterThan(0);
    expect(String(ws.getCell(`B${usedRow}`).value)).toBe(
      `${activeChemical.name} (mL)`,
    );
    expect(ws.getCell(`C${usedRow}`).value).toBe(10);
    expect(ws.getCell(`G${usedRow}`).value).toBe(50);
    expect((ws.getCell(`H${usedRow}`).value as any).result).toBe(150);
  });
});
