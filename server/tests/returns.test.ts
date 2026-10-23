import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { SemesterModel } from '../src/models/Semester';
import { BorrowingTransactionModel } from '../src/models/BorrowingTransaction';
import { ApparatusModel } from '../src/models/Apparatus';
import { InventoryMovementModel } from '../src/models/InventoryMovement';
import { ConditionLogModel } from '../src/models/ConditionLog';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';

// Borrowing is one transaction per line: equipment is one serialized item,
// apparatus is a counted group. A group return can be partial, and damaged or
// missing pieces are removed from the available balance while the transaction
// stays active until every piece is accounted for.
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

  // Every borrow in this suite needs a semester that covers today.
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
  const r = await auth(request(app).get('/api/inventory/items').query({ kind: itemKind, limit: 100 }));
  expect(r.status).toBe(200);
  return r.body.data.find((row: any) => row.unitId === unitId);
}

async function createEquipment(name: string, serialNumber?: string) {
  const r = await auth(request(app).post('/api/equipment')).send({
    name,
    initialUnit: serialNumber === undefined ? {} : { serialNumber },
  });
  expect(r.status).toBe(201);
  return { equipmentId: r.body.data.equipmentId as string, unit: r.body.data.units[0] as any };
}

async function createApparatus(name: string, quantity: number, categoryName = 'Chemistry') {
  const categories = await auth(request(app).get('/api/apparatus-categories'));
  const category = categories.body.data.find((c: any) => c.name === categoryName);
  expect(category).toBeDefined();

  const created = await auth(request(app).post('/api/apparatus')).send({
    name,
    categoryId: category.categoryId,
    initialQuantity: quantity,
  });
  expect(created.status).toBe(201);
  const apparatusId = created.body.data.apparatusId as string;
  const verified = await auth(
    request(app).post(`/api/apparatus/${apparatusId}/verify-opening`),
  ).send({ condition: 'GOOD' });
  expect(verified.status).toBe(200);

  return {
    apparatusId,
    code: created.body.data.code as string,
    groupCode: created.body.data.group.code as string,
    groupId: created.body.data.group.groupId as string,
    verified: verified.body.data,
  };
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

function returnOne(
  transactionId: string,
  body: { quantity?: number; conditionAfter?: string; note?: string; notes?: string } = {},
) {
  const { conditionAfter = 'GOOD', ...rest } = body;
  return auth(request(app).post(`/api/borrowings/${transactionId}/returns`)).send({
    conditionAfter,
    ...rest,
  });
}

test('returning equipment releases the unit and completes the item transaction', async () => {
  const { equipmentId, unit } = await createEquipment('Return Test Microscope', 'SN-RETURN-1');
  const created = await borrow([{
    itemKind: 'EQUIPMENT', itemId: equipmentId, unitId: unit.unitId, conditionBefore: 'GOOD',
  }]);

  expect(created.transactions).toHaveLength(1);
  const txn = created.transactions[0];
  expect(txn.item.quantity).toBe(1);
  expect(txn.item.returnedQuantity).toBe(0);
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
  expect(view.item.returnedQuantity).toBe(1);
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('AVAILABLE');

  // Reopening a settled transaction must be refused without touching the item.
  const again = await returnOne(txn.transactionId);
  expect(again.status).toBe(400);
  expect(again.body.error.code).toBe('VALIDATION_ERROR');
  expect((await inventoryRow('EQUIPMENT', unit.unitId)).status).toBe('AVAILABLE');
  expect((await openBatch(created.batch.batchId)).status).toBe('COMPLETED');
});

test('a counted apparatus group can be borrowed and returned in parts', async () => {
  const apparatus = await createApparatus('Return Test Beaker Group', 5);
  const created = await borrow([{
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
    quantity: 4, conditionBefore: 'GOOD',
  }]);

  expect(created.transactions).toHaveLength(1);
  const txn = created.transactions[0];
  expect(txn.item.quantity).toBe(4);
  expect(txn.item.code).toBe(apparatus.groupCode);
  const borrowMovement = await InventoryMovementModel.findOne({
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, type: 'BORROW',
  }).lean();
  expect(borrowMovement?.transactionId).toBe(txn.transactionId);

  let row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({ availableQuantity: 1, borrowedQuantity: 4, totalQuantity: 5 });
  expect(txn.batchId).toBe(created.batch.batchId);

  const first = await returnOne(txn.transactionId, { quantity: 2 });
  expect(first.status).toBe(201);

  let view = await openTransaction(txn.transactionId);
  expect(view.status).toBe('ACTIVE');
  expect(view.item.returnedQuantity).toBe(2);
  row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({ availableQuantity: 3, borrowedQuantity: 2, totalQuantity: 5 });
  expect((await openBatch(created.batch.batchId)).status).toBe('ACTIVE');

  const second = await returnOne(txn.transactionId, { quantity: 2 });
  expect(second.status).toBe(201);

  view = await openTransaction(txn.transactionId);
  expect(view.status).toBe('COMPLETED');
  expect(view.item.returnedQuantity).toBe(4);
  row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({ availableQuantity: 5, borrowedQuantity: 0, totalQuantity: 5 });
  expect((await openBatch(created.batch.batchId)).status).toBe('COMPLETED');

  const again = await returnOne(txn.transactionId, { quantity: 1 });
  expect(again.status).toBe(400);
  expect(again.body.error.code).toBe('VALIDATION_ERROR');
});

test('returned quantity cannot exceed what is still out', async () => {
  const apparatus = await createApparatus('Over Return Beaker Group', 3);
  const created = await borrow([{
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
    quantity: 2, conditionBefore: 'GOOD',
  }]);
  const txn = created.transactions[0];

  const tooMany = await returnOne(txn.transactionId, { quantity: 3 });
  expect(tooMany.status).toBe(400);
  expect(tooMany.body.error.code).toBe('VALIDATION_ERROR');

  const zero = await returnOne(txn.transactionId, { quantity: 0 });
  expect(zero.status).toBe(400);

  expect((await openTransaction(txn.transactionId)).item.returnedQuantity).toBe(0);
  expect((await inventoryRow('APPARATUS', apparatus.groupId)).borrowedQuantity).toBe(2);
});

test('damaged and missing returns leave available stock and shrink the group total', async () => {
  const apparatus = await createApparatus('Shrinkage Beaker Group', 5);
  const created = await borrow([{
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
    quantity: 4, conditionBefore: 'GOOD',
  }]);
  const txn = created.transactions[0];

  const damaged = await returnOne(txn.transactionId, {
    quantity: 1, conditionAfter: 'DAMAGED', note: 'Chipped rim',
  });
  expect(damaged.status).toBe(201);

  let row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({
    availableQuantity: 1, borrowedQuantity: 3, totalQuantity: 5,
  });
  expect(row.quantities.damaged).toBe(1);
  expect((await openTransaction(txn.transactionId)).status).toBe('ACTIVE');

  const missing = await returnOne(txn.transactionId, {
    quantity: 1, conditionAfter: 'MISSING', note: 'Lost in lab',
  });
  expect(missing.status).toBe(201);

  row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({
    availableQuantity: 1, borrowedQuantity: 2, totalQuantity: 4,
  });
  expect(row.quantities).toMatchObject({ damaged: 1, missing: 1 });

  // The remaining pieces come back clean, but the missing piece never returns
  // to the total. Two of the original five are now damaged/missing.
  const rest = await returnOne(txn.transactionId, { quantity: 2 });
  expect(rest.status).toBe(201);

  const done = await openTransaction(txn.transactionId);
  expect(done.status).toBe('COMPLETED');
  row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({
    availableQuantity: 3, borrowedQuantity: 0, totalQuantity: 4,
  });
  expect(row.quantities).toMatchObject({ available: 3, damaged: 1, missing: 1 });

  const stored = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
  expect(stored!.group.quantities.missing).toBe(1);
  expect(stored!.group.quantities.damaged).toBe(1);
  expect((await lookupReturn(apparatus.groupCode)).body.data.item.apparatus.availableQuantity).toBe(3);

  const returns = await InventoryMovementModel.find({
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, type: { $in: ['RETURN', 'DAMAGED', 'LOST'] },
  }).lean();
  expect(returns.map((m: any) => m.type).sort()).toEqual(['DAMAGED', 'LOST', 'RETURN']);
  const logs = await ConditionLogModel.find({ itemId: apparatus.apparatusId }).lean();
  expect(logs.some((l: any) => l.newCondition === 'DAMAGED' && l.quantity === 1)).toBe(true);
  expect(logs.some((l: any) => l.newCondition === 'MISSING' && l.quantity === 1)).toBe(true);
});

test('one borrow request creates one transaction per registry entry and one partial return leaves siblings alone', async () => {
  const equipment = await createEquipment('Return Test Scale', 'SN-RETURN-2');
  const apparatus = await createApparatus('Return Test Flask Group', 2);

  const created = await borrow([
    {
      itemKind: 'EQUIPMENT', itemId: equipment.equipmentId,
      unitId: equipment.unit.unitId, conditionBefore: 'GOOD',
    },
    {
      itemKind: 'APPARATUS', itemId: apparatus.apparatusId,
      unitId: apparatus.groupId, quantity: 2, conditionBefore: 'GOOD',
    },
  ]);

  expect(created.transactions).toHaveLength(2);
  const equipmentTxn = created.transactions.find((t: any) => t.item.itemKind === 'EQUIPMENT');
  const apparatusTxn = created.transactions.find((t: any) => t.item.itemKind === 'APPARATUS');
  expect(equipmentTxn.transactionId).not.toBe(apparatusTxn.transactionId);
  expect(apparatusTxn.item.quantity).toBe(2);

  expect((await inventoryRow('EQUIPMENT', equipment.unit.unitId)).status).toBe('BORROWED');
  expect((await inventoryRow('APPARATUS', apparatus.groupId)).borrowedQuantity).toBe(2);

  expect((await returnOne(equipmentTxn.transactionId)).status).toBe(201);
  expect((await inventoryRow('EQUIPMENT', equipment.unit.unitId)).status).toBe('AVAILABLE');
  expect((await inventoryRow('APPARATUS', apparatus.groupId)).borrowedQuantity).toBe(2);
  expect((await openTransaction(apparatusTxn.transactionId)).status).toBe('ACTIVE');
  expect((await openBatch(created.batch.batchId)).status).toBe('PARTIALLY_RETURNED');

  const active = await auth(request(app).get('/api/borrowings/active'));
  const activeIds = active.body.data.map((t: any) => t.transactionId);
  expect(activeIds).toContain(apparatusTxn.transactionId);
  expect(activeIds).not.toContain(equipmentTxn.transactionId);

  await returnOne(apparatusTxn.transactionId, { quantity: 2 });
  expect((await openBatch(created.batch.batchId)).status).toBe('COMPLETED');
});

test('the staff-set batch due date applies to every item; overdue stays per item', async () => {
  const apparatus = await createApparatus('Return Test Cylinder Group', 2);
  const batchDue = new Date(Date.now() + 7 * 86_400_000);

  const created = await borrow([
    {
      itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
      quantity: 1, conditionBefore: 'GOOD',
      // A stale client may still send an item-level date; the batch date wins.
      expectedReturnAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    },
    {
      itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
      quantity: 1, conditionBefore: 'GOOD',
    },
  ], { expectedReturnAt: batchDue.toISOString() });

  const [first, second] = created.transactions;
  expect(new Date(first.expectedReturnAt).getTime()).toBe(batchDue.getTime());
  expect(new Date(second.expectedReturnAt).getTime()).toBe(batchDue.getTime());

  const batchView = await openBatch(created.batch.batchId);
  expect(new Date(batchView.expectedReturnAt).getTime()).toBe(batchDue.getTime());
  expect(batchView.status).toBe('ACTIVE');

  await BorrowingTransactionModel.updateOne(
    { transactionId: first.transactionId },
    { expectedReturnAt: new Date(Date.now() - 60_000) },
  );

  const overdue = await auth(request(app).get('/api/borrowings/overdue'));
  const overdueIds = overdue.body.data.map((t: any) => t.transactionId);
  expect(overdueIds).toContain(first.transactionId);
  expect(overdueIds).not.toContain(second.transactionId);
});

test('return lookup resolves a group barcode to its active and last completed transaction', async () => {
  const apparatus = await createApparatus('Return Lookup Beaker Group', 2);
  const created = await borrow([{
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
    quantity: 2, conditionBefore: 'GOOD',
  }]);
  const txn = created.transactions[0];

  // Scanning the group opens the active loan without staff typing the TXN.
  const active = await lookupReturn(apparatus.groupCode);
  expect(active.status).toBe(200);
  expect(active.body.data.item.kind).toBe('APPARATUS');
  expect(active.body.data.item.apparatus.code).toBe(apparatus.groupCode);
  expect(active.body.data.latestTransaction).toMatchObject({
    transactionId: txn.transactionId, status: 'ACTIVE',
    quantity: 2, returnedQuantity: 0, remainingQuantity: 2,
  });

  await returnOne(txn.transactionId, { quantity: 1 });
  const partial = await lookupReturn(apparatus.groupCode);
  expect(partial.body.data.latestTransaction).toMatchObject({
    status: 'ACTIVE', quantity: 2, returnedQuantity: 1, remainingQuantity: 1,
  });

  await returnOne(txn.transactionId, { quantity: 1 });
  const after = await lookupReturn(apparatus.groupCode);
  expect(after.status).toBe(200);
  expect(after.body.data.latestTransaction).toMatchObject({
    transactionId: txn.transactionId, status: 'COMPLETED', remainingQuantity: 0,
  });
  expect(after.body.data.latestTransaction.returnedAt).toBeTruthy();
});

test('return lookup lists every active loan when a group is shared by borrowers', async () => {
  const apparatus = await createApparatus('Shared Group Return Lookup', 4);
  const first = await borrow([{
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
    quantity: 2, conditionBefore: 'GOOD',
  }]);
  const second = await borrow([{
    itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
    quantity: 1, conditionBefore: 'GOOD',
  }]);
  // Make the request order deterministic even when both borrows land in the
  // same millisecond.
  await BorrowingTransactionModel.updateOne(
    { transactionId: first.transactions[0].transactionId },
    { borrowedAt: new Date(Date.now() - 60_000) },
  );

  const r = await lookupReturn(apparatus.groupCode);
  expect(r.status).toBe(200);
  expect(r.body.data.latestTransaction).toMatchObject({
    transactionId: second.transactions[0].transactionId,
    borrowerName: 'Return Test Student',
    borrowerId: '2020-0001',
    quantity: 1,
    remainingQuantity: 1,
  });
  const activeIds = r.body.data.activeTransactions.map((t: any) => t.transactionId);
  expect(activeIds).toHaveLength(2);
  expect(activeIds).toEqual(expect.arrayContaining([
    first.transactions[0].transactionId,
    second.transactions[0].transactionId,
  ]));
});

test('return lookup reports a group with no borrow history', async () => {
  const apparatus = await createApparatus('Return Lookup Unborrowed Group', 1);

  const r = await lookupReturn(apparatus.groupCode);
  expect(r.status).toBe(200);
  expect(r.body.data.item.apparatus.code).toBe(apparatus.groupCode);
  expect(r.body.data.latestTransaction).toBeNull();
});

test('borrowing more than the available balance is refused without changing stock', async () => {
  const apparatus = await createApparatus('Over Borrow Group', 2);
  const r = await auth(request(app).post('/api/borrowings')).send({
    borrower,
    items: [{
      itemKind: 'APPARATUS', itemId: apparatus.apparatusId, unitId: apparatus.groupId,
      quantity: 3, conditionBefore: 'GOOD',
    }],
    expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  expect(r.status).toBe(409);
  expect(r.body.error.code).toBe('EQUIPMENT_UNAVAILABLE');

  const row = await inventoryRow('APPARATUS', apparatus.groupId);
  expect(row).toMatchObject({ availableQuantity: 2, borrowedQuantity: 0 });
});

test('an unverified group cannot be borrowed even when its pending count is positive', async () => {
  const categories = await auth(request(app).get('/api/apparatus-categories'));
  const category = categories.body.data.find((c: any) => c.name === 'Physics');
  const created = await auth(request(app).post('/api/apparatus')).send({
    name: 'Unverified Borrow Group',
    categoryId: category.categoryId,
    initialQuantity: 3,
  });
  expect(created.status).toBe(201);

  const r = await auth(request(app).post('/api/borrowings')).send({
    borrower,
    items: [{
      itemKind: 'APPARATUS', itemId: created.body.data.apparatusId,
      unitId: created.body.data.group.groupId, quantity: 1, conditionBefore: 'GOOD',
    }],
    expectedReturnAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  expect(r.status).toBe(409);
  expect(r.body.error.code).toBe('EQUIPMENT_UNAVAILABLE');
});

test('return lookup rejects catalog codes and unknown item codes', async () => {
  const catalogCode = await lookupReturn('APPG-0001');
  expect(catalogCode.status).toBe(400);
  expect(catalogCode.body.error.code).toBe('INVALID_BARCODE');

  const unknown = await lookupReturn('EQ-9999');
  expect(unknown.status).toBe(404);
  expect(unknown.body.error.code).toBe('EQUIPMENT_NOT_FOUND');
});

test('return lookup requires authentication', async () => {
  const r = await request(app).get('/api/borrowings/return-lookup/BA-0001');
  expect(r.status).toBe(401);
});
