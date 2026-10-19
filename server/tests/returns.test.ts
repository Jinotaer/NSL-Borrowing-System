import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';

// The return happy path had no coverage: this locks in that a return both
// settles the transaction and releases the physical unit back to AVAILABLE.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let token = '';

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  await UserModel.create({
    publicId: newId(), fullName: 'Test Admin', idNumber: 'ADMIN', email: 'admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  const login = await request(app).post('/api/auth/login').send({ idNumber: 'ADMIN', password: 'password123' });
  token = login.body.data.token;
  await ApparatusCategoryService.ensureSeeded();
});

afterAll(async () => { await mongoose.disconnect(); });

const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);

const borrower = {
  borrowerType: 'STUDENT' as const,
  studentId: '2020-0001',
  fullName: 'Return Test Student',
  college: 'College of Science',
};

async function openTransaction(transactionId: string) {
  const r = await auth(request(app).get(`/api/borrowings/${transactionId}`));
  expect(r.status).toBe(200);
  return r.body.data;
}

async function inventoryRow(itemKind: 'EQUIPMENT' | 'APPARATUS', unitId: string) {
  const r = await auth(request(app).get('/api/inventory/items').query({ kind: itemKind }));
  expect(r.status).toBe(200);
  return r.body.data.find((row: any) => row.unitId === unitId);
}

test('returning equipment releases the unit and completes the transaction', async () => {
  const create = await auth(request(app).post('/api/equipment')).send({
    name: 'Return Test Microscope',
    initialUnit: { serialNumber: 'SN-RETURN-1' },
  });
  expect(create.status).toBe(201);
  const equipmentId = create.body.data.equipmentId;
  const unit = create.body.data.units[0];

  const borrow = await auth(request(app).post('/api/borrowings')).send({
    borrower,
    items: [{
      itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: unit.unitId,
      quantity: 1, conditionBefore: 'GOOD',
    }],
    expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
    idSurrendered: false,
  });
  expect(borrow.status).toBe(201);
  const transactionId = borrow.body.data.transactionId;
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('BORROWED');

  const returned = await auth(
    request(app).post(`/api/borrowings/${transactionId}/returns`),
  ).send({
    items: [{
      itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: unit.unitId,
      quantity: 1, conditionAfter: 'GOOD',
    }],
    idReturned: true,
  });
  expect(returned.status).toBe(201);

  expect((await openTransaction(transactionId)).status).toBe('COMPLETED');
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('AVAILABLE');

  // Reopening a settled transaction must be refused without touching the item.
  const again = await auth(
    request(app).post(`/api/borrowings/${transactionId}/returns`),
  ).send({
    items: [{
      itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: unit.unitId,
      quantity: 1, conditionAfter: 'GOOD',
    }],
  });
  expect(again.status).toBe(400);
  expect(again.body.error.code).toBe('VALIDATION_ERROR');
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('AVAILABLE');
});

test('returning equipment and apparatus together settles the transaction and both registries', async () => {
  const equipment = await auth(request(app).post('/api/equipment')).send({
    name: 'Return Test Scale',
    initialUnit: { serialNumber: 'SN-RETURN-2' },
  });
  const equipmentId = equipment.body.data.equipmentId;
  const equipmentUnit = equipment.body.data.units[0];

  const categories = await auth(request(app).get('/api/apparatus-categories'));
  const apparatus = await auth(request(app).post('/api/apparatus')).send({
    name: 'Return Test Flask',
    categoryId: categories.body.data[0].categoryId,
  });
  const apparatusId = apparatus.body.data.apparatusId;
  const added = await auth(request(app).post(`/api/apparatus/${apparatusId}/units`)).send({ count: 1 });
  const apparatusUnit = added.body.data[0];

  const borrow = await auth(request(app).post('/api/borrowings')).send({
    borrower,
    items: [
      {
        itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: equipmentUnit.unitId,
        quantity: 1, conditionBefore: 'GOOD',
      },
      {
        itemKind: 'APPARATUS', itemId: apparatusId, unitId: apparatusUnit.unitId,
        quantity: 1, conditionBefore: 'GOOD',
      },
    ],
    expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
    idSurrendered: true,
  });
  expect(borrow.status).toBe(201);
  const transactionId = borrow.body.data.transactionId;

  const returned = await auth(
    request(app).post(`/api/borrowings/${transactionId}/returns`),
  ).send({
    items: [
      {
        itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: equipmentUnit.unitId,
        quantity: 1, conditionAfter: 'GOOD',
      },
      {
        itemKind: 'APPARATUS', itemId: apparatusId, unitId: apparatusUnit.unitId,
        quantity: 1, conditionAfter: 'FAIR',
      },
    ],
    idReturned: true,
  });
  expect(returned.status).toBe(201);

  expect((await openTransaction(transactionId)).status).toBe('COMPLETED');
  expect((await inventoryRow('EQUIPMENT', equipmentUnit.unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', apparatusUnit.unitId)).status).toBe('AVAILABLE');

  const active = await auth(request(app).get('/api/borrowings/active'));
  expect(active.body.data.map((t: any) => t.transactionId)).not.toContain(transactionId);
  const returnedList = await auth(request(app).get('/api/borrowings/returned'));
  expect(returnedList.body.data.map((t: any) => t.transactionId)).toContain(transactionId);
});

test('partial apparatus returns only release the units handed back', async () => {
  const categories = await auth(request(app).get('/api/apparatus-categories'));
  const categoryId = categories.body.data[0].categoryId;
  const create = await auth(request(app).post('/api/apparatus')).send({
    name: 'Return Test Beaker', categoryId,
  });
  const apparatusId = create.body.data.apparatusId;
  const added = await auth(request(app).post(`/api/apparatus/${apparatusId}/units`)).send({ count: 2 });
  const [first, second] = added.body.data;

  const borrow = await auth(request(app).post('/api/borrowings')).send({
    borrower,
    items: [
      { itemKind: 'APPARATUS', itemId: apparatusId, unitId: first.unitId, quantity: 1, conditionBefore: 'GOOD' },
      { itemKind: 'APPARATUS', itemId: apparatusId, unitId: second.unitId, quantity: 1, conditionBefore: 'GOOD' },
    ],
    expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
    idSurrendered: false,
  });
  expect(borrow.status).toBe(201);
  const transactionId = borrow.body.data.transactionId;

  const partial = await auth(
    request(app).post(`/api/borrowings/${transactionId}/returns`),
  ).send({
    items: [{
      itemKind: 'APPARATUS', itemId: apparatusId, unitId: first.unitId,
      quantity: 1, conditionAfter: 'GOOD',
    }],
    idReturned: false,
  });
  expect(partial.status).toBe(201);

  expect((await openTransaction(transactionId)).status).toBe('PARTIALLY_RETURNED');
  expect((await inventoryRow('APPARATUS', first.unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', second.unitId)).status).toBe('BORROWED');

  const rest = await auth(
    request(app).post(`/api/borrowings/${transactionId}/returns`),
  ).send({
    items: [{
      itemKind: 'APPARATUS', itemId: apparatusId, unitId: second.unitId,
      quantity: 1, conditionAfter: 'FAIR',
    }],
    idReturned: true,
  });
  expect(rest.status).toBe(201);

  const settled = await openTransaction(transactionId);
  expect(settled.status).toBe('COMPLETED');
  expect((await inventoryRow('APPARATUS', first.unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', second.unitId)).status).toBe('AVAILABLE');
});
