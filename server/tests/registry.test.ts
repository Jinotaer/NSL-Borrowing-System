import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { EquipmentModel } from '../src/models/Equipment';
import { ApparatusModel } from '../src/models/Apparatus';
import { ApparatusCategoryModel } from '../src/models/ApparatusCategory';
import { InventoryMovementModel } from '../src/models/InventoryMovement';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

// Registry behaviour: equipment is serialized one item at a time, apparatus is
// one quantity group with one category-prefixed barcode. A group stays pending
// until its opening count is verified, and category edits never rewrite codes.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let adminToken = '';
let staffToken = '';

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  await UserModel.create({
    publicId: newId(), fullName: 'Test Admin', idNumber: 'ADMIN', email: 'admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  await UserModel.create({
    publicId: newId(), fullName: 'Test Staff', idNumber: 'STAFF1', email: 'staff1@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
  });

  const login = async (idNumber: string) => {
    const r = await request(app).post('/api/auth/login').send({ idNumber, password: 'password123' });
    return r.body.data.token as string;
  };
  adminToken = await login('ADMIN');
  staffToken = await login('STAFF1');
  await ApparatusCategoryService.ensureSeeded();
});

afterAll(async () => { await mongoose.disconnect(); });

const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${adminToken}`);
const asStaff = (req: request.Test) => req.set('Authorization', `Bearer ${staffToken}`);

async function categoryNamed(name: string): Promise<any> {
  const r = await asStaff(request(app).get('/api/apparatus-categories?includeInactive=true'));
  expect(r.status).toBe(200);
  const row = r.body.data.find((c: any) => c.name === name);
  expect(row).toBeDefined();
  return row;
}

async function createEquipment(
  name: string,
  serialNumber?: string,
  withInitialUnit = true,
) {
  const r = await asStaff(request(app).post('/api/equipment')).send({
    name,
    ...(withInitialUnit
      ? { initialUnit: serialNumber === undefined ? {} : { serialNumber } }
      : {}),
  });
  expect(r.status).toBe(201);
  return r.body.data;
}

async function createApparatus(
  name: string,
  initialQuantity: number,
  categoryName = 'Chemistry',
  extra: Record<string, unknown> = {},
) {
  const category = await categoryNamed(categoryName);
  const r = await asStaff(request(app).post('/api/apparatus')).send({
    name,
    categoryId: category.categoryId,
    initialQuantity,
    ...extra,
  });
  expect(r.status).toBe(201);
  return r.body.data;
}

async function verifyOpening(apparatusId: string, condition = 'GOOD') {
  const r = await asStaff(
    request(app).post(`/api/apparatus/${apparatusId}/verify-opening`),
  ).send({ condition });
  expect(r.status).toBe(200);
  return r.body.data;
}

async function inventoryRow(itemKind: 'EQUIPMENT' | 'APPARATUS', unitId: string) {
  const r = await asStaff(request(app).get('/api/inventory/items').query({ kind: itemKind, limit: 100 }));
  expect(r.status).toBe(200);
  return r.body.data.find((row: any) => row.unitId === unitId);
}

function lookup(code: string) {
  return asStaff(request(app).get(`/api/inventory/barcode/${code}`));
}

describe('equipment registration and serials', () => {
  test('one request creates the catalog and its first available, scannable item', async () => {
    const created = await createEquipment('Ready Microscope', 'SN-READY-1');
    expect(created.code).toMatch(/^EQG-\d{4}$/);
    expect(created.units).toHaveLength(1);
    expect(created.units[0].code).toMatch(/^EQ-\d{4}$/);
    expect(created.units[0].status).toBe('AVAILABLE');

    const scan = await lookup(created.units[0].code);
    expect(scan.status).toBe(200);
    expect(scan.body.data.kind).toBe('EQUIPMENT');
    expect(scan.body.data.borrowable).toBe(true);
  });

  test('serial numbers are optional, and one catalog can hold serial-less items', async () => {
    const blank = await createEquipment('Unserialized Scale', '');
    expect(blank.units[0].serialNumber).toBeUndefined();
    expect((await lookup(blank.units[0].code)).body.data.borrowable).toBe(true);

    const added = await asStaff(
      request(app).post(`/api/equipment/${blank.equipmentId}/units`),
    ).send({ count: 2 });
    expect(added.status).toBe(201);
    expect(added.body.data).toHaveLength(2);
    expect(added.body.data.every((u: any) => u.serialNumber === undefined)).toBe(true);
    expect(new Set(added.body.data.map((u: any) => u.code)).size).toBe(2);
  });

  test('a supplied serial is globally unique on create and replenishment', async () => {
    await createEquipment('First Serialized Balance', 'SN-UNIQUE-1');

    const duplicateCreate = await asStaff(request(app).post('/api/equipment')).send({
      name: 'Second Serialized Balance',
      initialUnit: { serialNumber: 'SN-UNIQUE-1' },
    });
    expect(duplicateCreate.status).toBe(409);
    expect(duplicateCreate.body.error.code).toBe('CONFLICT');

    const target = await createEquipment('Third Serialized Balance');
    const duplicateAdd = await asStaff(
      request(app).post(`/api/equipment/${target.equipmentId}/units`),
    ).send({ count: 1, serials: ['SN-UNIQUE-1'] });
    expect(duplicateAdd.status).toBe(409);
    expect(duplicateAdd.body.error.code).toBe('CONFLICT');

    const twice = await asStaff(
      request(app).post(`/api/equipment/${target.equipmentId}/units`),
    ).send({ count: 2, serials: ['SN-BATCH-1', 'SN-BATCH-1'] });
    expect(twice.status).toBe(400);
  });
});

describe('apparatus groups and opening verification', () => {
  test('registration mints one category-prefixed group code and pending stock', async () => {
    const created = await createApparatus('Immediate Beaker Group', 3, 'Chemistry');
    expect(created.code).toMatch(/^APPG-\d{4}$/);
    expect(created.trackingMethod).toBe('QUANTITY');
    expect(created.units).toBeUndefined();
    expect(created.group.code).toMatch(/^CA-\d{4}$/);
    expect(created.group.quantities).toMatchObject({ pending: 3, available: 0, borrowed: 0 });
    expect(created.group.openingVerifiedAt).toBeUndefined();

    const before = await lookup(created.group.code);
    expect(before.status).toBe(200);
    expect(before.body.data.borrowable).toBe(false);
    expect(before.body.data.apparatus.status).toBe('PENDING_VERIFICATION');
    expect(before.body.data.apparatus.availableQuantity).toBe(0);

    const verified = await verifyOpening(created.apparatusId);
    expect(verified.group.quantities).toMatchObject({ pending: 0, available: 3 });
    expect(verified.group.openingVerifiedAt).toBeTruthy();

    const after = await lookup(created.group.code);
    expect(after.body.data.borrowable).toBe(true);
    expect(after.body.data.apparatus.status).toBe('AVAILABLE');
    expect(after.body.data.apparatus.availableQuantity).toBe(3);
    expect(after.body.data.apparatus.totalQuantity).toBe(3);

    const row = await inventoryRow('APPARATUS', created.group.groupId);
    expect(row.status).toBe('AVAILABLE');
    expect(row.availableQuantity).toBe(3);
    expect(row.totalQuantity).toBe(3);
    expect(row.openingVerified).toBe(true);
  });

  test('an opening count can be recorded as damaged or missing instead of available', async () => {
    const damaged = await createApparatus('Damaged Opening Flask', 2, 'Biology');
    const verified = await verifyOpening(damaged.apparatusId, 'DAMAGED');
    expect(verified.group.quantities).toMatchObject({
      pending: 0, available: 0, damaged: 2,
    });
    const scan = await lookup(damaged.group.code);
    expect(scan.body.data.apparatus.status).toBe('DAMAGED');
    expect(scan.body.data.borrowable).toBe(false);
    expect(scan.body.data.apparatus.availableQuantity).toBe(0);
  });

  test('disposable apparatus reports a Disposable status and is not borrowable', async () => {
    const created = await createApparatus('Single-use Pipette Tips', 20, 'Biology', {
      disposable: true,
    });
    await verifyOpening(created.apparatusId);

    const row = await inventoryRow('APPARATUS', created.group.groupId);
    expect(row.status).toBe('DISPOSABLE');
    expect(row.disposable).toBe(true);

    const filtered = await asStaff(
      request(app).get('/api/inventory/items').query({
        kind: 'APPARATUS', status: 'DISPOSABLE', limit: 100,
      }),
    );
    expect(filtered.body.data.some((r: any) => r.itemId === created.apparatusId)).toBe(true);

    const scan = await lookup(created.group.code);
    expect(scan.body.data.apparatus.status).toBe('DISPOSABLE');
    expect(scan.body.data.borrowable).toBe(false);

    const cleared = await asStaff(
      request(app).patch(`/api/inventory/items/APPARATUS/${created.apparatusId}/units/${created.group.groupId}`),
    ).send({
      name: 'Single-use Pipette Tips',
      targetKind: 'APPARATUS',
      categoryId: created.categoryId,
      disposable: false,
    });
    expect(cleared.status).toBe(200);
    expect((await inventoryRow('APPARATUS', created.group.groupId)).status).toBe('AVAILABLE');
  });

  test('opening quantities must be whole numbers from 1 to 500', async () => {    const chemistry = await categoryNamed('Chemistry');
    for (const initialQuantity of [0, 501, 1.5]) {
      const r = await asStaff(request(app).post('/api/apparatus')).send({
        name: `Invalid Count ${initialQuantity}`,
        categoryId: chemistry.categoryId,
        initialQuantity,
      });
      expect(r.status).toBe(400);
    }
  });

  test('restocking after verification adds available quantity without minting a new code', async () => {
    const created = await createApparatus('Restocked Cylinder Group', 2, 'Physics');
    await verifyOpening(created.apparatusId);
    const originalCode = created.group.code;

    const added = await asStaff(
      request(app).post(`/api/apparatus/${created.apparatusId}/units`),
    ).send({ count: 4 });
    expect(added.status).toBe(201);
    expect(added.body.data.group.code).toBe(originalCode);
    expect(added.body.data.group.quantities).toMatchObject({ available: 6, pending: 0 });

    const onlyGroup = await ApparatusModel.findOne({ apparatusId: created.apparatusId });
    expect((onlyGroup as any).group.code).toBe(originalCode);
    expect((onlyGroup as any).units).toBeUndefined();
  });

  test('restocking before verification joins pending and becomes lendable only after verification', async () => {
    const created = await createApparatus('Pending Restock Group', 1, 'General Laboratory');
    const added = await asStaff(
      request(app).post(`/api/apparatus/${created.apparatusId}/units`),
    ).send({ count: 4 });
    expect(added.status).toBe(201);
    expect(added.body.data.group.quantities).toMatchObject({ pending: 5, available: 0 });
    expect((await lookup(created.group.code)).body.data.borrowable).toBe(false);

    const verified = await verifyOpening(created.apparatusId);
    expect(verified.group.quantities).toMatchObject({ pending: 0, available: 5 });
  });

  test('a damaged or missing restock still waits for opening verification', async () => {
    const created = await createApparatus('Unverified Condition Group', 2, 'Chemistry');
    const added = await asStaff(
      request(app).post(`/api/apparatus/${created.apparatusId}/units`),
    ).send({ count: 1, condition: 'MISSING' });
    expect(added.status).toBe(201);
    expect(added.body.data.group.quantities).toMatchObject({
      pending: 3, available: 0, damaged: 0, missing: 0,
    });

    const verified = await verifyOpening(created.apparatusId, 'DAMAGED');
    expect(verified.group.quantities).toMatchObject({
      pending: 0, available: 0, damaged: 3, missing: 0,
    });
  });

  test('movement history records the opening balance and verification transfer', async () => {
    const created = await createApparatus('Movement History Group', 6, 'Chemistry');
    await verifyOpening(created.apparatusId, 'FAIR');
    const movements = await InventoryMovementModel.find({
      itemKind: 'APPARATUS',
      itemId: created.apparatusId,
    }).sort({ timestamp: 1 }).lean();
    expect(movements).toHaveLength(2);
    expect(movements[0]).toMatchObject({
      type: 'INITIAL_STOCK', quantity: 6, toBucket: 'pending',
    });
    expect(movements[1]).toMatchObject({
      type: 'ADJUSTMENT', quantity: 6, fromBucket: 'pending', toBucket: 'available',
    });
  });
});

describe('apparatus category prefixes and vocabulary', () => {
  test('each category has its own counter and code namespace', async () => {
    const bio = await createApparatus('Biology Group One', 1, 'Biology');
    const bioAgain = await createApparatus('Biology Group Two', 1, 'Biology');
    const chem = await createApparatus('Chemistry Group One', 1, 'Chemistry');

    expect(bio.group.code).toMatch(/^BA-\d{4}$/);
    expect(bioAgain.group.code).toMatch(/^BA-\d{4}$/);
    expect(chem.group.code).toMatch(/^CA-\d{4}$/);
    expect(bio.group.code).not.toBe(bioAgain.group.code);

    const scan = await lookup(chem.group.code);
    expect(scan.body.data.kind).toBe('APPARATUS');
    expect(scan.body.data.apparatus.code).toBe(chem.group.code);
  });

  test('custom categories accept an explicit prefix, and duplicate or reserved prefixes are refused', async () => {
    const created = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Microbiology', codePrefix: 'MI',
    });
    expect(created.status).toBe(201);
    expect(created.body.data.codePrefix).toBe('MI');

    const apparatus = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Petri Dish Group',
      categoryId: created.body.data.categoryId,
      initialQuantity: 5,
    });
    expect(apparatus.status).toBe(201);
    expect(apparatus.body.data.group.code).toMatch(/^MI-\d{4}$/);

    const reserved = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Equipment Impostor', codePrefix: 'EQ',
    });
    expect(reserved.status).toBe(400);
    expect(reserved.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');

    const duplicate = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Duplicate Biology', codePrefix: 'BA',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
  });

  test('an unknown category id is refused and only an admin can add categories', async () => {
    const unknown = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'No Category Beaker',
      categoryId: 'missing-category',
      initialQuantity: 1,
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');

    const staffCreate = await asStaff(request(app).post('/api/apparatus-categories')).send({
      name: 'Staff Made Category', codePrefix: 'SM',
    });
    expect(staffCreate.status).toBe(403);
  });

  test('a retired category refuses new apparatus but keeps existing groups editable', async () => {
    const category = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Retired Discipline', codePrefix: 'RD',
    });
    expect(category.status).toBe(201);
    const existing = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Retired Discipline Group',
      categoryId: category.body.data.categoryId,
      initialQuantity: 2,
    });
    expect(existing.status).toBe(201);

    const retired = await asAdmin(
      request(app).patch(`/api/apparatus-categories/${category.body.data.categoryId}/deactivate`),
    ).send({});
    expect(retired.status).toBe(200);

    const refused = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'New Group In Retired Category',
      categoryId: category.body.data.categoryId,
      initialQuantity: 1,
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');

    const edited = await asStaff(request(app).patch(
      `/api/inventory/items/APPARATUS/${existing.body.data.apparatusId}/units/${existing.body.data.group.groupId}`,
    )).send({
      name: 'Renamed Retired Discipline Group',
      targetKind: 'APPARATUS',
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.code).toBe(existing.body.data.group.code);
  });

  test('Other resolves to a real category once and is never persisted as the sentinel', async () => {
    const first = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Other Group One',
      categoryId: 'OTHER',
      otherCategory: 'Glassware',
      otherCategoryPrefix: 'GW',
      initialQuantity: 1,
    });
    expect(first.status).toBe(201);
    expect(first.body.data.category).toBe('Glassware');
    expect(first.body.data.categoryId).not.toBe('OTHER');
    expect(first.body.data.group.code).toMatch(/^GW-\d{4}$/);

    const second = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Other Group Two',
      categoryId: 'OTHER',
      otherCategory: 'glassware',
      initialQuantity: 1,
    });
    expect(second.status).toBe(201);
    expect(second.body.data.categoryId).toBe(first.body.data.categoryId);

    const unnamed = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Unnamed Other Group',
      categoryId: 'OTHER',
      initialQuantity: 1,
    });
    expect(unnamed.status).toBe(400);
  });
});

describe('editing items in place', () => {
  test('equipment name and serial change on the targeted unit only', async () => {
    const created = await createEquipment('Editable Microscope', 'SN-EDIT-1');
    const added = await asStaff(
      request(app).post(`/api/equipment/${created.equipmentId}/units`),
    ).send({ count: 1, serials: ['SN-EDIT-2'] });
    expect(added.status).toBe(201);

    const edited = await asStaff(request(app).patch(
      `/api/inventory/items/EQUIPMENT/${created.equipmentId}/units/${created.units[0].unitId}`,
    )).send({
      name: 'Edited Microscope Catalog',
      targetKind: 'EQUIPMENT',
      serialNumber: 'SN-EDIT-1-NEW',
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.moved).toBe(false);
    expect(edited.body.data.code).toBe(created.units[0].code);

    const stored = await EquipmentModel.findOne({ equipmentId: created.equipmentId });
    expect(stored!.name).toBe('Edited Microscope Catalog');
    expect(stored!.units[0].serialNumber).toBe('SN-EDIT-1-NEW');
    expect(stored!.units[1].serialNumber).toBe('SN-EDIT-2');
  });

  test('saving the same serial is allowed, a duplicate is refused, and blank clears it', async () => {
    const created = await createEquipment('Serial Edit Rules', 'SN-EDIT-RULE');
    const route = `/api/inventory/items/EQUIPMENT/${created.equipmentId}/units/${created.units[0].unitId}`;

    const same = await asStaff(request(app).patch(route)).send({
      name: 'Serial Edit Rules', targetKind: 'EQUIPMENT', serialNumber: 'SN-EDIT-RULE',
    });
    expect(same.status).toBe(200);

    await createEquipment('Serial Conflict Owner', 'SN-EDIT-TAKEN');
    const conflict = await asStaff(request(app).patch(route)).send({
      name: 'Serial Edit Rules', targetKind: 'EQUIPMENT', serialNumber: 'SN-EDIT-TAKEN',
    });
    expect(conflict.status).toBe(409);

    const cleared = await asStaff(request(app).patch(route)).send({
      name: 'Serial Edit Rules', targetKind: 'EQUIPMENT', serialNumber: '',
    });
    expect(cleared.status).toBe(200);
    const stored = await EquipmentModel.findOne({ equipmentId: created.equipmentId });
    expect(stored!.units[0].serialNumber).toBeUndefined();
  });

  test('editing an apparatus group changes category in place without rewriting its barcode', async () => {
    const created = await createApparatus('Category Edit Group', 4, 'Chemistry');
    await verifyOpening(created.apparatusId);
    const biology = await categoryNamed('Biology');

    const edited = await asStaff(request(app).patch(
      `/api/inventory/items/APPARATUS/${created.apparatusId}/units/${created.group.groupId}`,
    )).send({
      name: 'Renamed Category Edit Group',
      targetKind: 'APPARATUS',
      categoryId: biology.categoryId,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.moved).toBe(false);
    expect(edited.body.data.code).toBe(created.group.code);
    expect(edited.body.data.quantity).toBe(4);

    const stored = await ApparatusModel.findOne({ apparatusId: created.apparatusId });
    expect(stored!.name).toBe('Renamed Category Edit Group');
    expect(stored!.categoryId).toBe(biology.categoryId);
    expect(stored!.category).toBe('Biology');
    expect(stored!.group.code).toBe(created.group.code);
    expect(stored!.group.quantities.available).toBe(4);
  });
});

describe('changing registries is a real move', () => {
  test('one equipment item becomes a verified one-piece apparatus group and archives an empty source', async () => {
    const created = await createEquipment('Move To Apparatus', 'SN-MOVE-AP');
    const chemistry = await categoryNamed('Chemistry');

    const moved = await asStaff(request(app).patch(
      `/api/inventory/items/EQUIPMENT/${created.equipmentId}/units/${created.units[0].unitId}`,
    )).send({
      name: 'Moved Beaker Group',
      targetKind: 'APPARATUS',
      categoryId: chemistry.categoryId,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.data).toMatchObject({
      moved: true, itemKind: 'APPARATUS', quantity: 1,
    });
    expect(moved.body.data.code).toMatch(/^CA-\d{4}$/);
    expect(moved.body.data.catalogCode).toMatch(/^APPG-\d{4}$/);

    const source = await EquipmentModel.findOne({ equipmentId: created.equipmentId });
    expect(source!.units).toHaveLength(0);
    expect(source!.active).toBe(false);

    const scan = await lookup(moved.body.data.code);
    expect(scan.body.data.kind).toBe('APPARATUS');
    expect(scan.body.data.borrowable).toBe(true);
    expect(scan.body.data.apparatus.serialNumber).toBeUndefined();
  });

  test('moving one unit out of a multi-unit equipment catalog leaves the catalog active', async () => {
    const created = await createEquipment('Multi Move Source', 'SN-MULTI-MOVE');
    await asStaff(request(app).post(`/api/equipment/${created.equipmentId}/units`)).send({ count: 1 });
    const chemistry = await categoryNamed('Chemistry');

    const moved = await asStaff(request(app).patch(
      `/api/inventory/items/EQUIPMENT/${created.equipmentId}/units/${created.units[0].unitId}`,
    )).send({ name: 'Moved Multi Piece', targetKind: 'APPARATUS', categoryId: chemistry.categoryId });
    expect(moved.status).toBe(200);

    const source = await EquipmentModel.findOne({ equipmentId: created.equipmentId });
    expect(source!.units).toHaveLength(1);
    expect(source!.active).toBe(true);
  });

  test('one verified available group becomes an equipment item and empties the group', async () => {
    const created = await createApparatus('Move To Equipment Group', 1, 'Biology');
    await verifyOpening(created.apparatusId);

    const moved = await asStaff(request(app).patch(
      `/api/inventory/items/APPARATUS/${created.apparatusId}/units/${created.group.groupId}`,
    )).send({
      name: 'Moved Bench Meter',
      targetKind: 'EQUIPMENT',
      serialNumber: 'SN-MOVED-EQ',
    });
    expect(moved.status).toBe(200);
    expect(moved.body.data).toMatchObject({
      moved: true, itemKind: 'EQUIPMENT', quantity: 1, serialNumber: 'SN-MOVED-EQ',
    });
    expect(moved.body.data.code).toMatch(/^EQ-\d{4}$/);

    const source = await ApparatusModel.findOne({ apparatusId: created.apparatusId });
    expect(source).toBeTruthy();
    expect(source!.group.code).toBe(created.group.code);
    expect(source!.group.quantities).toMatchObject({
      pending: 0, available: 0, borrowed: 0, damaged: 0,
      maintenance: 0, missing: 0, retired: 0,
    });

    const scan = await lookup(moved.body.data.code);
    expect(scan.body.data.borrowable).toBe(true);
    expect(scan.body.data.equipment.serialNumber).toBe('SN-MOVED-EQ');
  });

  test('a multi-piece or unverified group cannot move to equipment', async () => {
    const multi = await createApparatus('Multi Piece Group', 2, 'Chemistry');
    await verifyOpening(multi.apparatusId);
    const multiMove = await asStaff(request(app).patch(
      `/api/inventory/items/APPARATUS/${multi.apparatusId}/units/${multi.group.groupId}`,
    )).send({ name: 'Multi Piece Group', targetKind: 'EQUIPMENT' });
    expect(multiMove.status).toBe(409);
    expect(multiMove.body.error.code).toBe('CONFLICT');

    const pending = await createApparatus('Unverified Move Group', 1, 'Chemistry');
    const pendingMove = await asStaff(request(app).patch(
      `/api/inventory/items/APPARATUS/${pending.apparatusId}/units/${pending.group.groupId}`,
    )).send({ name: 'Unverified Move Group', targetKind: 'EQUIPMENT' });
    expect(pendingMove.status).toBe(409);
    expect(pendingMove.body.error.code).toBe('CONFLICT');
  });

  test('a move to equipment refuses a serial already in use', async () => {
    await createEquipment('Serial Owner For Move', 'SN-MOVE-TAKEN');
    const group = await createApparatus('Serial Conflict Group', 1, 'Chemistry');
    await verifyOpening(group.apparatusId);

    const conflict = await asStaff(request(app).patch(
      `/api/inventory/items/APPARATUS/${group.apparatusId}/units/${group.group.groupId}`,
    )).send({
      name: 'Serial Conflict Group',
      targetKind: 'EQUIPMENT',
      serialNumber: 'SN-MOVE-TAKEN',
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('CONFLICT');
  });
});

describe('barcode resolver and filters', () => {
  test('catalog codes are rejected with an explanation', async () => {
    for (const code of ['EQG-0001', 'APPG-0001']) {
      const r = await lookup(code);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('INVALID_BARCODE');
      expect(r.body.error.message).toMatch(/batch of items/i);
    }
  });

  test('inventory search resolves the group code, catalog code and category', async () => {
    const created = await createApparatus('Searchable Group', 2, 'Physics');
    for (const search of [created.group.code, created.code, 'Searchable Group', 'Physics']) {
      const r = await asStaff(request(app).get('/api/inventory/items').query({
        kind: 'APPARATUS', search, limit: 50,
      }));
      expect(r.status).toBe(200);
      expect(r.body.data.some((row: any) => row.itemId === created.apparatusId)).toBe(true);
    }
  });

  test('the raw apparatus list filters by pending group status', async () => {
    const pending = await createApparatus('Pending Filter Group', 2, 'Chemistry');
    const r = await asStaff(request(app).get('/api/apparatus').query({
      status: 'PENDING_VERIFICATION', limit: 100,
    }));
    expect(r.status).toBe(200);
    expect(r.body.data.some((row: any) => row.apparatusId === pending.apparatusId)).toBe(true);
  });

  test('the seeded vocabulary has stable category prefixes', async () => {
    const seeded = await ApparatusCategoryModel.find({
      name: { $in: ['Biology', 'Chemistry', 'Physics', 'General Laboratory'] },
    }).lean();
    const prefixes = Object.fromEntries(seeded.map((c: any) => [c.name, c.codePrefix]));
    expect(prefixes).toEqual({
      Biology: 'BA',
      Chemistry: 'CA',
      Physics: 'PA',
      'General Laboratory': 'GL',
    });
  });

  test('ensureSeeded adds a missing default category only once', async () => {
    await ApparatusCategoryModel.deleteOne({ name: 'Biology' });

    const first = await ApparatusCategoryService.ensureSeeded();
    expect(first.added).toBe(1);
    const biology = await ApparatusCategoryModel.findOne({ name: 'Biology' }).lean();
    expect(biology?.codePrefix).toBe('BA');

    const second = await ApparatusCategoryService.ensureSeeded();
    expect(second.added).toBe(0);
    expect(await ApparatusCategoryModel.countDocuments({ name: /^Biology$/i })).toBe(1);
  });

  test('category list restores predefined categories when the collection is empty', async () => {
    await ApparatusCategoryModel.deleteMany({});

    const response = await asStaff(request(app).get('/api/apparatus-categories'));

    expect(response.status).toBe(200);
    expect(response.body.data.map((category: any) => category.name)).toEqual([
      'Biology',
      'Chemistry',
      'General Laboratory',
      'Physics',
    ]);
  });

  test('the legacy Other category is retired rather than offered', async () => {
    // A pre-existing database still carries the seeded catch-all.
    await ApparatusCategoryModel.create({
      categoryId: newId(),
      name: 'Other',
      codePrefix: 'OT',
      active: true,
    });
    const result = await ApparatusCategoryService.ensureSeeded();
    expect(result.retired).toBe(1);

    const live = await asStaff(request(app).get('/api/apparatus-categories'));
    expect(live.body.data.some((c: any) => c.name === 'Other')).toBe(false);

    const all = await asStaff(request(app).get('/api/apparatus-categories?includeInactive=true'));
    expect(all.body.data.find((c: any) => c.name === 'Other').active).toBe(false);

    // It cannot sneak back in through the "Other…" text box either.
    const reused = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Retired Other Group',
      categoryId: 'OTHER',
      otherCategory: 'Other',
      initialQuantity: 1,
    });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');
  });
});
