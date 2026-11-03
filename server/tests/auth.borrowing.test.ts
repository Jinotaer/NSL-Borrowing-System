import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { SemesterModel } from '../src/models/Semester';
import { EquipmentModel } from '../src/models/Equipment';
import { BorrowingTransactionModel } from '../src/models/BorrowingTransaction';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';

// Integration tests run against a dedicated local test DB.
// Set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/labtrack_test before running.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  await UserModel.create({
    publicId: newId(), fullName: 'Test Admin', idNumber: 'ADMIN', email: 'admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  await UserModel.create({
    publicId: newId(), fullName: 'Disabled Staff', idNumber: 'DISABLED', email: 'disabled@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: false,
  });

  // Borrowing is gated by a university-defined semester. These tests exercise
  // the borrow/return flow, so provide a term that covers today.
  const now = new Date();
  const academicYear = `${now.getFullYear()}-${now.getFullYear() + 1}`;
  await SemesterModel.create({
    semesterId: newId(),
    term: '1ST',
    academicYear,
    label: `1st Semester, AY ${academicYear}`,
    startDate: new Date(now.getFullYear(), now.getMonth(), 1),
    endDate: new Date(now.getFullYear(), now.getMonth() + 6, 0, 23, 59, 59, 999),
    createdBy: 'TEST',
  });
});

afterAll(async () => { await mongoose.disconnect(); });

async function loginAs(identifier: string, password = 'password123') {
  const body = identifier.includes('@') ? { email: identifier, password } : { idNumber: identifier, password };
  const r = await request(app).post('/api/auth/login').send(body);
  return r;
}

describe('auth', () => {
  test('valid login returns token', async () => {
    const r = await loginAs('admin');
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.data.token).toBeDefined();
  });
  test('valid email login returns token', async () => {
    const r = await loginAs('admin@labtrack.local');
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.data.token).toBeDefined();
  });
  // The client hydrates its persisted profile from /auth/me on boot. It must
  // return the login shape (id/fullName/email), not the raw JWT payload.
  test('me returns the login user shape', async () => {
    const login = await loginAs('admin');
    const r = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.data.token}`);
    expect(r.status).toBe(200);
    expect(r.body.data.user).toMatchObject({
      fullName: 'Test Admin', idNumber: 'ADMIN', email: 'admin@labtrack.local', role: 'ADMIN',
    });
    expect(r.body.data.user.id).toBeDefined();
    expect(r.body.data.user.userId).toBeUndefined();
  });
  test('missing identifier → 400 VALIDATION_ERROR', async () => {
    const r = await request(app).post('/api/auth/login').send({ password: 'password123' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('invalid login → 401 AUTH_INVALID_CREDENTIALS', async () => {
    const r = await loginAs('admin', 'wrong');
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
  });
  test('disabled account → 403 AUTH_ACCOUNT_DISABLED', async () => {
    const r = await loginAs('disabled');
    expect(r.status).toBe(403);
  });
  test('wrong role blocked from admin route', async () => {
    // create staff, login, try POST /users (ADMIN only)
    const admin = await loginAs('admin');
    const token = admin.body.data.token;
    await request(app).post('/api/users').set('Authorization', `Bearer ${token}`)
      .send({ fullName: 'Staff One', idNumber: 'STAFF1', email: 'staff1@labtrack.local', password: 'password123', role: 'STAFF' });
    const staff = await loginAs('staff1');
    const r = await request(app).get('/api/audit').set('Authorization', `Bearer ${staff.body.data.token}`);
    expect(r.status).toBe(403);
  });

  test('public registration creates a pending STAFF account and ignores a supplied role', async () => {
    const r = await request(app).post('/api/auth/register').send({
      fullName: 'Self Registered', idNumber: 'SELF1', email: 'self1@labtrack.local',
      password: 'password123', role: 'ADMIN', position: 'Administrative Aide IV',
    });
    expect(r.status).toBe(201);
    expect(r.body.data.token).toBeUndefined();
    expect(r.body.data.pendingApproval).toBe(true);
    expect(r.body.data.user).toMatchObject({ idNumber: 'SELF1', role: 'STAFF', position: 'Administrative Aide IV' });
    const user = await UserModel.findOne({ idNumber: 'SELF1' });
    expect(user?.role).toBe('STAFF');
    expect(user?.position).toBe('Administrative Aide IV');
    expect(user?.active).toBe(false);
    expect(user?.approvalPending).toBe(true);
    // A wrong password must not reveal that the account exists / is pending.
    const wrong = await loginAs('self1@labtrack.local', 'wrongpassword');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    const blocked = await loginAs('self1@labtrack.local');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('AUTH_ACCOUNT_PENDING');
    const admin = await loginAs('admin');
    const approved = await request(app).patch(`/api/users/${user!.publicId}/approve`)
      .set('Authorization', `Bearer ${admin.body.data.token}`);
    expect(approved.status).toBe(200);
    expect(approved.body.data.active).toBe(true);
    expect(approved.body.data.approvalPending).toBe(false);
  });

  test('public registration rejects a duplicate email', async () => {
    const r = await request(app).post('/api/auth/register').send({
      fullName: 'Another Person', idNumber: 'SELF2', email: 'self1@labtrack.local', password: 'password123',
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });

  test('public registration rejects a duplicate ID number', async () => {
    const r = await request(app).post('/api/auth/register').send({
      fullName: 'Another Person', idNumber: 'SELF1', email: 'self2@labtrack.local', password: 'password123',
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });

  test('staff can update their own name, ID, and email without changing role or active', async () => {
    const login = await loginAs('self1@labtrack.local');
    const r = await request(app).put('/api/users/me')
      .set('Authorization', `Bearer ${login.body.data.token}`)
      .send({
        fullName: 'Self Updated', idNumber: 'self-100', email: 'self.updated@labtrack.local',
        role: 'ADMIN', active: false,
      });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      fullName: 'Self Updated', idNumber: 'SELF-100', email: 'self.updated@labtrack.local', role: 'STAFF',
    });
    const user = await UserModel.findOne({ publicId: r.body.data.id });
    expect(user?.role).toBe('STAFF');
    expect(user?.active).toBe(true);
  });

  test('profile update rejects another user\'s email', async () => {
    const login = await loginAs('self.updated@labtrack.local');
    const r = await request(app).put('/api/users/me')
      .set('Authorization', `Bearer ${login.body.data.token}`)
      .send({ email: 'admin@labtrack.local' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });

  test('changing a password requires the current one and accepts the new one', async () => {
    const login = await loginAs('self.updated@labtrack.local');
    const token = login.body.data.token;
    const wrong = await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'wrong-password', newPassword: 'newpassword123' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('AUTH_CURRENT_PASSWORD_INVALID');

    const changed = await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'password123', newPassword: 'newpassword123' });
    expect(changed.status).toBe(200);

    expect((await loginAs('self.updated@labtrack.local', 'password123')).status).toBe(401);
    expect((await loginAs('self.updated@labtrack.local', 'newpassword123')).status).toBe(200);
  });
});

describe('borrowing guards', () => {
  test('unauthenticated borrowing → 401', async () => {
    const r = await request(app).post('/api/borrowings').send({});
    expect(r.status).toBe(401);
  });
  test('malformed payload → 400 VALIDATION_ERROR', async () => {
    const admin = await loginAs('admin');
    const r = await request(app).post('/api/borrowings')
      .set('Authorization', `Bearer ${admin.body.data.token}`)
      .send({ borrower: {}, items: [] });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('borrowing and returning', () => {
  test('disposable apparatus is refused at checkout', async () => {
    await ApparatusCategoryService.ensureSeeded();
    const admin = await loginAs('admin');
    const token = admin.body.data.token;
    const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);

    const categories = await auth(request(app).get('/api/apparatus-categories'));
    const categoryId = categories.body.data[0].categoryId;
    const created = await auth(request(app).post('/api/apparatus')).send({
      name: 'Disposable Pipette Tips',
      categoryId,
      initialQuantity: 5,
      disposable: true,
    });
    expect(created.status).toBe(201);
    const catalog = created.body.data;
    await auth(request(app).post(`/api/apparatus/${catalog.apparatusId}/verify-opening`)).send({});

    const borrowed = await auth(request(app).post('/api/borrowings')).send({
      borrower: {
        borrowerType: 'STUDENT',
        studentId: '2026-0002',
        fullName: 'Disposable Tester',
        college: 'College of Nursing',
      },
      items: [{
        itemKind: 'APPARATUS',
        itemId: catalog.apparatusId,
        unitId: catalog.group.groupId,
        quantity: 1,
        conditionBefore: 'GOOD',
      }],
      expectedReturnAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    expect(borrowed.status).toBe(409);
    expect(borrowed.body.error.message).toMatch(/disposable/i);
  });

  test('a returned unit becomes available and leaves the active list', async () => {
    const admin = await loginAs('admin');
    const token = admin.body.data.token;
    const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);

    const equipment = await auth(request(app).post('/api/equipment')).send({
      name: 'Return Flow Microscope',
      initialUnit: { serialNumber: 'RETURN-FLOW-001' },
    });
    expect(equipment.status).toBe(201);
    const catalog = equipment.body.data;
    const unit = catalog.units[0];

    const borrowed = await auth(request(app).post('/api/borrowings')).send({
      borrower: {
        borrowerType: 'STUDENT',
        studentId: '2026-0001',
        fullName: 'Return Tester',
        college: 'College of Nursing',
      },
      items: [{
        itemKind: 'EQUIPMENT',
        itemId: catalog.equipmentId,
        unitId: unit.unitId,
        conditionBefore: 'GOOD',
      }],
      expectedReturnAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    expect(borrowed.status).toBe(201);
    const batch = borrowed.body.data.batch;
    const txn = borrowed.body.data.transactions[0];
    const transactionId = txn.transactionId;
    expect(batch.batchId).toMatch(/^BRW-\d{5}$/);
    expect(transactionId).toMatch(/^TXN-\d{5}$/);
    expect(batch.itemCount).toBe(1);

    const afterBorrow = await EquipmentModel.findOne({ equipmentId: catalog.equipmentId });
    expect(afterBorrow!.units[0].status).toBe('BORROWED');

    const returned = await auth(
      request(app).post(`/api/borrowings/${transactionId}/returns`),
    ).send({ conditionAfter: 'GOOD' });
    expect(returned.status).toBe(201);

    const afterReturn = await EquipmentModel.findOne({ equipmentId: catalog.equipmentId });
    expect(afterReturn!.units[0].status).toBe('AVAILABLE');
    expect(afterReturn!.units[0].condition).toBe('GOOD');

    const saved = await BorrowingTransactionModel.findOne({ transactionId });
    expect(saved!.status).toBe('COMPLETED');
    expect(saved!.returnedAt).toBeDefined();
    expect(saved!.item.unitId).toBe(unit.unitId);

    const batchView = await auth(request(app).get(`/api/borrowings/batches/${batch.batchId}`));
    expect(batchView.status).toBe(200);
    expect(batchView.body.data.status).toBe('COMPLETED');
    expect(batchView.body.data.transactions).toHaveLength(1);

    const active = await auth(request(app).get('/api/borrowings/active'));
    expect(active.body.data.map((t: any) => t.transactionId)).not.toContain(transactionId);

    const returnedList = await auth(request(app).get('/api/borrowings/returned'));
    expect(returnedList.body.data.map((t: any) => t.transactionId)).toContain(transactionId);
  });
});
