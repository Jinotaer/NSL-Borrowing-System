import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { BorrowingTransactionModel } from '../src/models/BorrowingTransaction';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let adminToken = '';
let staffToken = '';
let activeSemesterId = '';
let activeEndDate = '';

function dateOnly(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

const admin = (r: request.Test) => r.set('Authorization', `Bearer ${adminToken}`);
const staff = (r: request.Test) => r.set('Authorization', `Bearer ${staffToken}`);

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();

  await UserModel.create([
    {
      publicId: newId(),
      fullName: 'Semester Admin',
      idNumber: 'SEM-ADMIN',
      email: 'sem-admin@labtrack.local',
      passwordHash: await hashPassword('password123'),
      role: 'ADMIN',
      active: true,
    },
    {
      publicId: newId(),
      fullName: 'Semester Staff',
      idNumber: 'SEM-STAFF',
      email: 'sem-staff@labtrack.local',
      passwordHash: await hashPassword('password123'),
      role: 'STAFF',
      active: true,
    },
  ]);

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ idNumber: 'SEM-ADMIN', password: 'password123' });
  adminToken = adminLogin.body.data.token;

  const staffLogin = await request(app)
    .post('/api/auth/login')
    .send({ idNumber: 'SEM-STAFF', password: 'password123' });
  staffToken = staffLogin.body.data.token;
});

afterAll(async () => {
  await mongoose.disconnect();
});

describe('semester calendar and borrowing gate', () => {
  test('there is no current semester before one is created', async () => {
    const r = await staff(request(app).get('/api/semesters/current'));
    expect(r.status).toBe(200);
    expect(r.body.data).toBeNull();

    const list = await staff(request(app).get('/api/semesters'));
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);
  });

  test('borrowing is refused while no semester covers today', async () => {
    const r = await staff(request(app).post('/api/borrowings')).send({
      borrower: {
        borrowerType: 'STUDENT',
        studentId: '2026-9001',
        fullName: 'No Semester Student',
        college: 'College of Science',
      },
      items: [
        {
          itemKind: 'EQUIPMENT',
          itemId: 'missing-catalog',
          unitId: 'missing-unit',
          conditionBefore: 'GOOD',
        },
      ],
      expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    // The gate runs before the catalog lookup, so the useful code is the
    // missing-semester one, not EQUIPMENT_NOT_FOUND.
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('SEMESTER_REQUIRED');
  });

  test('staff can create the active semester that opens borrowing', async () => {
    const now = new Date();
    const start = dateOnly(addDays(now, -3));
    const end = dateOnly(addDays(now, 20));

    const r = await staff(request(app).post('/api/semesters')).send({
      term: '1ST',
      academicYear: '2026-2027',
      startDate: start,
      endDate: end,
    });

    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({
      term: '1ST',
      academicYear: '2026-2027',
      startDate: expect.any(String),
      endDate: expect.any(String),
      status: 'ACTIVE',
    });
    activeSemesterId = r.body.data.semesterId;
    activeEndDate = end;

    const current = await staff(request(app).get('/api/semesters/current'));
    expect(current.status).toBe(200);
    expect(current.body.data.semesterId).toBe(activeSemesterId);
  });

  test('only an administrator can backfill a semester that already started', async () => {
    const dates = {
      term: '2ND',
      academicYear: '2019-2020',
      startDate: '2020-01-06',
      endDate: '2020-05-29',
    };

    const denied = await staff(request(app).post('/api/semesters')).send(dates);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    const allowed = await admin(request(app).post('/api/semesters')).send(dates);
    expect(allowed.status).toBe(201);
    expect(allowed.body.data.status).toBe('CLOSED');
    expect(allowed.body.data.endDate).toBeDefined();

    const removed = await admin(
      request(app).delete(`/api/semesters/${allowed.body.data.semesterId}`),
    );
    expect(removed.status).toBe(200);
  });

  test('overlapping semester dates are refused', async () => {
    const now = new Date();
    const r = await staff(request(app).post('/api/semesters')).send({
      term: '2ND',
      academicYear: '2026-2027',
      startDate: dateOnly(addDays(now, 5)),
      endDate: dateOnly(addDays(now, 15)),
    });

    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('SEMESTER_OVERLAP');
  });

  test('staff cannot edit a semester after it starts', async () => {
    const now = new Date();
    const r = await staff(request(app).put(`/api/semesters/${activeSemesterId}`)).send({
      endDate: dateOnly(addDays(now, 25)),
    });

    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
  });

  test('an administrator can correct an active semester', async () => {
    const now = new Date();
    const end = dateOnly(addDays(now, 30));
    const r = await admin(request(app).put(`/api/semesters/${activeSemesterId}`)).send({
      endDate: end,
    });

    expect(r.status).toBe(200);
    expect(r.body.data.endDate).toBeDefined();
    activeEndDate = end;
  });

  test('staff can create and edit an upcoming semester', async () => {
    const now = new Date();
    const start = dateOnly(addDays(now, 45));
    const end = dateOnly(addDays(now, 120));

    const created = await staff(request(app).post('/api/semesters')).send({
      term: '2ND',
      academicYear: '2026-2027',
      startDate: start,
      endDate: end,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe('UPCOMING');
    const upcomingId = created.body.data.semesterId;

    const updated = await staff(request(app).put(`/api/semesters/${upcomingId}`)).send({
      endDate: dateOnly(addDays(now, 125)),
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.status).toBe('UPCOMING');

    // An upcoming term must be started by an administrator, not by editing its
    // start date back into the past.
    const moved = await staff(request(app).put(`/api/semesters/${upcomingId}`)).send({
      startDate: dateOnly(addDays(now, -1)),
    });
    expect(moved.status).toBe(403);
    expect(moved.body.error.code).toBe('FORBIDDEN');

    const staffDelete = await staff(
      request(app).delete(`/api/semesters/${upcomingId}`),
    );
    expect(staffDelete.status).toBe(403);

    const adminDelete = await admin(
      request(app).delete(`/api/semesters/${upcomingId}`),
    );
    expect(adminDelete.status).toBe(200);
  });

  test('staff cannot edit an upcoming semester that already has borrowing records', async () => {
    const now = new Date();
    const created = await staff(request(app).post('/api/semesters')).send({
      term: 'SUMMER',
      academicYear: '2027-2028',
      startDate: dateOnly(addDays(now, 140)),
      endDate: dateOnly(addDays(now, 200)),
    });
    expect(created.status).toBe(201);
    const semesterId = created.body.data.semesterId;

    // This state is only reachable when an ADMIN has moved dates after records
    // were captured, but the service must still stop staff from rewriting it.
    await BorrowingTransactionModel.create({
      transactionId: 'TXN-SEMESTER-LOCK',
      batchId: 'BRW-SEMESTER-LOCK',
      borrower: {
        borrowerType: 'STUDENT',
        studentId: '2026-9003',
        fullName: 'Semester Lock Student',
        college: 'College of Science',
      },
      item: {
        itemKind: 'EQUIPMENT',
        itemId: 'semester-lock-catalog',
        unitId: 'semester-lock-unit',
        code: 'EQ-9999',
        catalogCode: 'EQG-9999',
        name: 'Semester Lock Item',
        quantity: 1,
        returnedQuantity: 0,
        conditionBefore: 'GOOD',
      },
      borrowedAt: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 150,
        10,
        0,
        0,
      ),
      expectedReturnAt: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 160,
        10,
        0,
        0,
      ),
      processedBy: 'test-admin',
    });

    const staffEdit = await staff(request(app).put(`/api/semesters/${semesterId}`)).send({
      endDate: dateOnly(addDays(now, 220)),
    });
    expect(staffEdit.status).toBe(403);
    expect(staffEdit.body.error.code).toBe('FORBIDDEN');

    const adminEdit = await admin(request(app).put(`/api/semesters/${semesterId}`)).send({
      endDate: dateOnly(addDays(now, 210)),
    });
    expect(adminEdit.status).toBe(200);

    await BorrowingTransactionModel.deleteOne({ transactionId: 'TXN-SEMESTER-LOCK' });
    const removed = await admin(request(app).delete(`/api/semesters/${semesterId}`));
    expect(removed.status).toBe(200);
  });

  test('a semester with a borrowing record cannot be deleted', async () => {
    const created = await staff(request(app).post('/api/equipment')).send({
      name: 'Semester Gate Microscope',
      initialUnit: { serialNumber: 'SEM-GATE-001' },
    });
    expect(created.status).toBe(201);
    const catalog = created.body.data;

    const borrowed = await staff(request(app).post('/api/borrowings')).send({
      borrower: {
        borrowerType: 'STUDENT',
        studentId: '2026-9002',
        fullName: 'Semester Gate Student',
        college: 'College of Science',
      },
      items: [
        {
          itemKind: 'EQUIPMENT',
          itemId: catalog.equipmentId,
          unitId: catalog.units[0].unitId,
          conditionBefore: 'GOOD',
        },
      ],
      expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(borrowed.status).toBe(201);

    const removed = await admin(
      request(app).delete(`/api/semesters/${activeSemesterId}`),
    );
    expect(removed.status).toBe(409);
    expect(removed.body.error.code).toBe('SEMESTER_HAS_BORROWS');
  });

  test('rejects an inverted date range and an unknown semester', async () => {
    const invalid = await staff(request(app).post('/api/semesters')).send({
      term: 'SUMMER',
      academicYear: '2026-2027',
      startDate: '2026-12-20',
      endDate: '2026-12-01',
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const impossible = await staff(request(app).post('/api/semesters')).send({
      term: 'SUMMER',
      academicYear: '2026-2027',
      startDate: '2026-02-30',
      endDate: '2026-03-10',
    });
    expect(impossible.status).toBe(400);
    expect(impossible.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await admin(
      request(app).put('/api/semesters/does-not-exist'),
    ).send({ endDate: activeEndDate });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('SEMESTER_NOT_FOUND');
  });
});
