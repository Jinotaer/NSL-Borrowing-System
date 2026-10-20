import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { BorrowingTransactionModel } from '../src/models/BorrowingTransaction';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';

// One transaction is one physical item: these tests lock in that returning that
// transaction releases exactly that unit, leaves its batch siblings alone, and
// rolls the batch status up from the children.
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

async function openBatch(batchId: string) {
  const r = await auth(request(app).get(`/api/borrowings/batches/${batchId}`));
  expect(r.status).toBe(200);
  return r.body.data;
}

function lookupReturn(code: string) {
  return auth(request(app).get(`/api/borrowings/return-lookup/${code}`));
}

async function inventoryRow(itemKind: 'EQUIPMENT' | 'APPARATUS', unitId: string) {
  const r = await auth(request(app).get('/api/inventory/items').query({ kind: itemKind }));
  expect(r.status).toBe(200);
  return r.body.data.find((row: any) => row.unitId === unitId);
}

async function createEquipment(name: string, serialNumber: string) {
  const r = await auth(request(app).post('/api/equipment')).send({
    name,
    initialUnit: { serialNumber },
  });
  expect(r.status).toBe(201);
  return { equipmentId: r.body.data.equipmentId as string, unit: r.body.data.units[0] as any };
}

async function createApparatus(name: string, count: number) {
  const categories = await auth(request(app).get('/api/apparatus-categories'));
  const categoryId = categories.body.data[0].categoryId;
  const created = await auth(request(app).post('/api/apparatus')).send({ name, categoryId });
  expect(created.status).toBe(201);
  const apparatusId = created.body.data.apparatusId as string;
  const added = await auth(request(app).post(`/api/apparatus/${apparatusId}/units`)).send({ count });
  expect(added.status).toBe(201);
  return { apparatusId, units: added.body.data as any[] };
}

async function borrow(items: any[], opts: { expectedReturnAt?: string } = {}) {
  const r = await auth(request(app).post('/api/borrowings')).send({
    borrower,
    items,
    expectedReturnAt: opts.expectedReturnAt ?? new Date(Date.now() + 86_400_000).toISOString(),
  });
  expect(r.status).toBe(201);
  return r.body.data;
}

function returnOne(transactionId: string, conditionAfter = 'GOOD', notes?: string) {
  return auth(request(app).post(`/api/borrowings/${transactionId}/returns`)).send({
    conditionAfter,
    ...(notes ? { notes } : {}),
  });
}

test('returning equipment releases the unit and completes the item transaction', async () => {
  const { equipmentId, unit } = await createEquipment('Return Test Microscope', 'SN-RETURN-1');
  const created = await borrow([{
    itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: unit.unitId, conditionBefore: 'GOOD',
  }]);

  expect(created.transactions).toHaveLength(1);
  const txn = created.transactions[0];
  expect(created.batch.batchId).toMatch(/^BRW-\d{5}$/);
  expect(txn.transactionId).toMatch(/^TXN-\d{5}$/);
  expect(txn.batchId).toBe(created.batch.batchId);
  expect(created.batch.itemCount).toBe(1);
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('BORROWED');

  const returned = await returnOne(txn.transactionId);
  expect(returned.status).toBe(201);

  const view = await openTransaction(txn.transactionId);
  expect(view.status).toBe('COMPLETED');
  expect(view.returnedAt).toBeDefined();
  expect(view.item.code).toBe(unit.code);
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('AVAILABLE');

  // Reopening a settled transaction must be refused without touching the item.
  const again = await returnOne(txn.transactionId);
  expect(again.status).toBe(400);
  expect(again.body.error.code).toBe('VALIDATION_ERROR');
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('AVAILABLE');

  expect((await openBatch(created.batch.batchId)).status).toBe('COMPLETED');
});

test('returning one item leaves its siblings active and the batch partially returned', async () => {
  const { apparatusId, units } = await createApparatus('Return Test Beaker', 2);
  const created = await borrow([
    { itemKind: 'APPARATUS', itemId: apparatusId, unitId: units[0].unitId, conditionBefore: 'GOOD' },
    { itemKind: 'APPARATUS', itemId: apparatusId, unitId: units[1].unitId, conditionBefore: 'GOOD' },
  ]);

  expect(created.transactions).toHaveLength(2);
  const [first, second] = created.transactions;
  expect(first.batchId).toBe(created.batch.batchId);
  expect(second.batchId).toBe(created.batch.batchId);

  const partial = await returnOne(first.transactionId);
  expect(partial.status).toBe(201);

  expect((await openTransaction(first.transactionId)).status).toBe('COMPLETED');
  expect((await openTransaction(second.transactionId)).status).toBe('ACTIVE');
  expect((await inventoryRow('APPARATUS', units[0].unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', units[1].unitId)).status).toBe('BORROWED');
  expect((await openBatch(created.batch.batchId)).status).toBe('PARTIALLY_RETURNED');

  const active = await auth(request(app).get('/api/borrowings/active'));
  const activeIds = active.body.data.map((t: any) => t.transactionId);
  expect(activeIds).toContain(second.transactionId);
  expect(activeIds).not.toContain(first.transactionId);

  const returnedList = await auth(request(app).get('/api/borrowings/returned'));
  const returnedIds = returnedList.body.data.map((t: any) => t.transactionId);
  expect(returnedIds).toContain(first.transactionId);
  expect(returnedIds).not.toContain(second.transactionId);

  const rest = await returnOne(second.transactionId, 'FAIR');
  expect(rest.status).toBe(201);

  expect((await openTransaction(second.transactionId)).status).toBe('COMPLETED');
  expect((await inventoryRow('APPARATUS', units[0].unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', units[1].unitId)).status).toBe('AVAILABLE');
  expect((await openBatch(created.batch.batchId)).status).toBe('COMPLETED');

  const activeAfter = await auth(request(app).get('/api/borrowings/active'));
  const activeAfterIds = activeAfter.body.data.map((t: any) => t.transactionId);
  expect(activeAfterIds).not.toContain(first.transactionId);
  expect(activeAfterIds).not.toContain(second.transactionId);
});

test('one borrow request creates one item transaction per registry entry', async () => {
  const equipment = await createEquipment('Return Test Scale', 'SN-RETURN-2');
  const apparatus = await createApparatus('Return Test Flask', 1);

  const created = await borrow([
    {
      itemKind: 'EQUIPMENT', itemId: equipment.equipmentId,
      unitId: equipment.unit.unitId, conditionBefore: 'GOOD',
    },
    {
      itemKind: 'APPARATUS', itemId: apparatus.apparatusId,
      unitId: apparatus.units[0].unitId, conditionBefore: 'GOOD',
    },
  ]);

  expect(created.transactions).toHaveLength(2);
  const equipmentTxn = created.transactions.find((t: any) => t.item.itemKind === 'EQUIPMENT');
  const apparatusTxn = created.transactions.find((t: any) => t.item.itemKind === 'APPARATUS');
  expect(equipmentTxn.transactionId).not.toBe(apparatusTxn.transactionId);

  expect((await inventoryRow('EQUIPMENT', equipment.unit.unitId)).status).toBe('BORROWED');
  expect((await inventoryRow('APPARATUS', apparatus.units[0].unitId)).status).toBe('BORROWED');

  expect((await returnOne(equipmentTxn.transactionId)).status).toBe(201);
  expect((await inventoryRow('EQUIPMENT', equipment.unit.unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', apparatus.units[0].unitId)).status).toBe('BORROWED');
  expect((await openBatch(created.batch.batchId)).status).toBe('PARTIALLY_RETURNED');
});

test('the staff-set batch due date applies to every item; overdue stays per item', async () => {
  const { apparatusId, units } = await createApparatus('Return Test Cylinder', 2);
  const batchDue = new Date(Date.now() + 7 * 86_400_000);

  const created = await borrow([
    {
      itemKind: 'APPARATUS', itemId: apparatusId, unitId: units[0].unitId,
      conditionBefore: 'GOOD',
      // A stale client may still send an item-level date; the batch date wins.
      expectedReturnAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    },
    { itemKind: 'APPARATUS', itemId: apparatusId, unitId: units[1].unitId, conditionBefore: 'GOOD' },
  ], { expectedReturnAt: batchDue.toISOString() });

  const [first, second] = created.transactions;
  expect(new Date(first.expectedReturnAt).getTime()).toBe(batchDue.getTime());
  expect(new Date(second.expectedReturnAt).getTime()).toBe(batchDue.getTime());

  const batchView = await openBatch(created.batch.batchId);
  expect(new Date(batchView.expectedReturnAt).getTime()).toBe(batchDue.getTime());
  expect(batchView.status).toBe('ACTIVE');

  // Overdue is still derived per item even though siblings share one due date.
  await BorrowingTransactionModel.updateOne(
    { transactionId: first.transactionId },
    { expectedReturnAt: new Date(Date.now() - 60_000) },
  );

  const overdue = await auth(request(app).get('/api/borrowings/overdue'));
  const overdueIds = overdue.body.data.map((t: any) => t.transactionId);
  expect(overdueIds).toContain(first.transactionId);
  expect(overdueIds).not.toContain(second.transactionId);
});

test('return lookup resolves an item barcode to its active and last completed transaction', async () => {
  const { apparatusId, units } = await createApparatus('Return Lookup Beaker', 2);
  const created = await borrow([
    { itemKind: 'APPARATUS', itemId: apparatusId, unitId: units[0].unitId, conditionBefore: 'GOOD' },
    { itemKind: 'APPARATUS', itemId: apparatusId, unitId: units[1].unitId, conditionBefore: 'GOOD' },
  ]);

  // Scanning the item opens the active loan without staff typing the TXN.
  const active = await lookupReturn(units[0].code);
  expect(active.status).toBe(200);
  expect(active.body.data.item.kind).toBe('APPARATUS');
  expect(active.body.data.item.apparatus.code).toBe(units[0].code);
  expect(active.body.data.latestTransaction.transactionId).toBe(created.transactions[0].transactionId);
  expect(active.body.data.latestTransaction.status).toBe('ACTIVE');

  expect((await returnOne(created.transactions[0].transactionId)).status).toBe(201);

  // The same scan now reports the settled record, not "unknown item".
  const after = await lookupReturn(units[0].code);
  expect(after.status).toBe(200);
  expect(after.body.data.latestTransaction.transactionId).toBe(created.transactions[0].transactionId);
  expect(after.body.data.latestTransaction.status).toBe('COMPLETED');
  expect(after.body.data.latestTransaction.returnedAt).toBeTruthy();

  // The sibling is still out and resolves to its own active TXN.
  const sibling = await lookupReturn(units[1].code);
  expect(sibling.body.data.latestTransaction.transactionId).toBe(created.transactions[1].transactionId);
  expect(sibling.body.data.latestTransaction.status).toBe('ACTIVE');
});

test('return lookup reports a unit with no borrow history', async () => {
  const { units } = await createApparatus('Return Lookup Unborrowed', 1);

  const r = await lookupReturn(units[0].code);
  expect(r.status).toBe(200);
  expect(r.body.data.item.apparatus.code).toBe(units[0].code);
  expect(r.body.data.latestTransaction).toBeNull();
});

test('return lookup rejects catalog codes and unknown units', async () => {
  const catalogCode = await lookupReturn('APPG-0001');
  expect(catalogCode.status).toBe(400);
  expect(catalogCode.body.error.code).toBe('INVALID_BARCODE');

  const unknown = await lookupReturn('EQ-9999');
  expect(unknown.status).toBe(404);
  expect(unknown.body.error.code).toBe('EQUIPMENT_NOT_FOUND');
});

test('return lookup requires authentication', async () => {
  const r = await request(app).get('/api/borrowings/return-lookup/APP-0001');
  expect(r.status).toBe(401);
});
