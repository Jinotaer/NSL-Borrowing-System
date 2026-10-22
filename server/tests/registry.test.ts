import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { EquipmentModel } from '../src/models/Equipment';
import { ApparatusModel } from '../src/models/Apparatus';
import { AuditLogModel } from '../src/models/AuditLog';
import { BarcodeService } from '../src/services/BarcodeService';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';
import { ApparatusCategoryModel } from '../src/models/ApparatusCategory';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

// Registration behaviour: stock is lendable as soon as it is minted, and the
// serial/category rules keep the two registries coherent.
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

async function firstCategoryId(): Promise<string> {
  const r = await asStaff(request(app).get('/api/apparatus-categories'));
  expect(r.status).toBe(200);
  expect(r.body.data.length).toBeGreaterThan(0);
  return r.body.data[0].categoryId;
}

async function registerEquipment(name: string, count: number) {
  const create = await asAdmin(request(app).post('/api/equipment')).send({ name });
  const equipmentId = create.body.data.equipmentId;
  const serials = Array.from(
    { length: count },
    (_, i) => `${create.body.data.code}-SN-${String(i + 1).padStart(3, '0')}`,
  );
  const units = await asStaff(
    request(app).post(`/api/equipment/${equipmentId}/units`),
  ).send({ count, serials });
  return { equipmentId, code: create.body.data.code, units: units.body.data };
}

async function registerApparatus(name: string, count: number, categoryId?: string) {
  const resolvedCategoryId = categoryId ?? await firstCategoryId();
  const create = await asAdmin(request(app).post('/api/apparatus')).send({
    name,
    categoryId: resolvedCategoryId,
  });
  const apparatusId = create.body.data.apparatusId;
  const units = await asStaff(
    request(app).post(`/api/apparatus/${apparatusId}/units`),
  ).send({ count });
  return {
    apparatusId,
    code: create.body.data.code,
    categoryId: resolvedCategoryId,
    units: units.body.data,
  };
}

describe('new stock is immediately lendable', () => {
  test('equipment units are minted available and scan as borrowable', async () => {
    const { equipmentId, units } = await registerEquipment('Ready Microscope', 3);
    expect(units).toHaveLength(3);
    expect(units.every((u: any) => u.status === 'AVAILABLE')).toBe(true);

    // Every unit has its own distinct code, and the barcode resolver agrees the
    // item is lendable right away.
    expect(new Set(units.map((u: any) => u.code)).size).toBe(3);
    const lookup = await asStaff(request(app).get(`/api/inventory/barcode/${units[0].code}`));
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.borrowable).toBe(true);

    const doc = await EquipmentModel.findOne({ equipmentId });
    expect((doc as any).openingStock).toBeUndefined();
  });

  test('apparatus units are minted available and scan as borrowable', async () => {
    const categoryId = await firstCategoryId();
    const create = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Immediate Graduated Cylinder', categoryId,
    });
    const apparatusId = create.body.data.apparatusId;

    const units = await asStaff(
      request(app).post(`/api/apparatus/${apparatusId}/units`),
    ).send({ count: 2 });
    expect(units.body.data.every((u: any) => u.status === 'AVAILABLE')).toBe(true);

    const lookup = await asStaff(
      request(app).get(`/api/inventory/barcode/${units.body.data[0].code}`),
    );
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.borrowable).toBe(true);

    const stored = await ApparatusModel.findOne({ apparatusId });
    expect((stored as any).openingStock).toBeUndefined();
  });
});

describe('apparatus category barcode prefixes', () => {
  test('mints per-category codes and keeps each prefix counter independent', async () => {
    const list = await asStaff(request(app).get('/api/apparatus-categories'));
    const biology = list.body.data.find((c: any) => c.name === 'Biology');
    const chemistry = list.body.data.find((c: any) => c.name === 'Chemistry');
    expect(biology?.codePrefix).toBe('BA');
    expect(chemistry?.codePrefix).toBe('CA');

    const bioFirst = await registerApparatus('Prefix Biology One', 1, biology.categoryId);
    const bioSecond = await registerApparatus('Prefix Biology Two', 1, biology.categoryId);
    const chemFirst = await registerApparatus('Prefix Chemistry One', 1, chemistry.categoryId);
    expect(bioFirst.units[0].code).toMatch(/^BA-\d{4}$/);
    expect(bioSecond.units[0].code).toMatch(/^BA-\d{4}$/);
    expect(chemFirst.units[0].code).toMatch(/^CA-\d{4}$/);
    expect(bioFirst.units[0].code).not.toBe(bioSecond.units[0].code);

    const lookup = await asStaff(
      request(app).get(`/api/inventory/barcode/${chemFirst.units[0].code}`),
    );
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.kind).toBe('APPARATUS');
    expect(lookup.body.data.apparatus.code).toBe(chemFirst.units[0].code);
  });

  test('creates a custom category with an explicit prefix and uses it for the first item', async () => {
    const category = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Barcode Custom Category',
      codePrefix: 'MZ',
    });
    expect(category.status).toBe(201);
    expect(category.body.data.codePrefix).toBe('MZ');

    const create = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Custom Prefix Beaker',
      categoryId: 'OTHER',
      otherCategory: 'Barcode Custom Category',
      otherCategoryPrefix: 'MZ',
    });
    expect(create.status).toBe(201);
    const units = await asStaff(
      request(app).post(`/api/apparatus/${create.body.data.apparatusId}/units`),
    ).send({ count: 1 });
    expect(units.body.data[0].code).toBe('MZ-0001');
  });

  test('rejects a duplicate or reserved category prefix', async () => {
    const duplicate = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Duplicate Prefix Category',
      codePrefix: 'BA',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    const reserved = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Reserved Prefix Category',
      codePrefix: 'EQ',
    });
    expect(reserved.status).toBe(400);
    expect(reserved.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');
  });
});

describe('equipment serials are optional and unique', () => {
  test('one request creates the catalog and its first item', async () => {
    const r = await asAdmin(request(app).post('/api/equipment')).send({
      name: 'Serialized Analytical Balance',
      initialUnit: { serialNumber: '  SN-ATOMIC-001  ' },
    });
    expect(r.status).toBe(201);
    expect(r.body.data.units).toHaveLength(1);
    expect(r.body.data.units[0].serialNumber).toBe('SN-ATOMIC-001');
    expect(r.body.data.units[0].status).toBe('AVAILABLE');
    expect((r.body.data as any).openingStock).toBeUndefined();

    // The first item is lendable without a separate confirmation step.
    const lookup = await asStaff(
      request(app).get(`/api/inventory/barcode/${r.body.data.units[0].code}`),
    );
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.borrowable).toBe(true);
  });

  test('a duplicate serial is refused without creating a second catalog', async () => {
    const before = await EquipmentModel.countDocuments({});
    const first = await asAdmin(request(app).post('/api/equipment')).send({
      name: 'Unique Serial A',
      initialUnit: { serialNumber: 'SN-DUPLICATE-001' },
    });
    expect(first.status).toBe(201);

    const second = await asAdmin(request(app).post('/api/equipment')).send({
      name: 'Unique Serial B',
      initialUnit: { serialNumber: 'SN-DUPLICATE-001' },
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CONFLICT');
    expect(await EquipmentModel.countDocuments({})).toBe(before + 1);
  });

  test('registers and replenishes equipment without a serial', async () => {
    const create = await asAdmin(request(app).post('/api/equipment')).send({
      name: 'No Serial Stock',
      initialUnit: { serialNumber: '' },
    });
    expect(create.status).toBe(201);
    expect(create.body.data.units).toHaveLength(1);
    expect(create.body.data.units[0].serialNumber).toBeUndefined();

    const r = await asStaff(
      request(app).post(`/api/equipment/${create.body.data.equipmentId}/units`),
    ).send({ count: 2 });
    expect(r.status).toBe(201);
    expect(r.body.data).toHaveLength(2);
    expect(r.body.data.every((u: any) => u.serialNumber === undefined)).toBe(true);
    expect(r.body.data.every((u: any) => u.status === 'AVAILABLE')).toBe(true);
  });

  test('a duplicate serial on replenishment is refused', async () => {
    const { equipmentId, code } = await registerEquipment('Duplicate Replenishment', 1);
    const r = await asStaff(
      request(app).post(`/api/equipment/${equipmentId}/units`),
    ).send({ count: 1, serials: [`${code}-SN-001`] });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });

  test('the same serial twice in one batch is refused', async () => {
    const create = await asAdmin(request(app).post('/api/equipment')).send({ name: 'Batch Duplicate' });
    const r = await asStaff(
      request(app).post(`/api/equipment/${create.body.data.equipmentId}/units`),
    ).send({ count: 2, serials: ['SAME-SERIAL', 'SAME-SERIAL'] });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('editing an equipment item in place', () => {
  test('updates the catalog name and the unit serial', async () => {
    const { equipmentId, code, units } = await registerEquipment('Editable Microscope', 1);
    const unit = units[0];
    const r = await asStaff(
      request(app).patch(`/api/inventory/items/EQUIPMENT/${equipmentId}/units/${unit.unitId}`),
    ).send({
      name: 'Edited Microscope',
      targetKind: 'EQUIPMENT',
      serialNumber: '  SN-EDITED-001  ',
    });
    expect(r.status).toBe(200);
    expect(r.body.data.serialNumber).toBe('SN-EDITED-001');

    const stored = await EquipmentModel.findOne({ equipmentId });
    expect(stored!.name).toBe('Edited Microscope');
    expect(stored!.code).toBe(code);
    expect(stored!.units[0].serialNumber).toBe('SN-EDITED-001');
    expect(stored!.units[0].code).toBe(unit.code);
  });

  test('refuses a serial already used by another item', async () => {
    const owner = await registerEquipment('Edit Serial Owner', 1);
    const target = await registerEquipment('Edit Serial Target', 1);
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${target.equipmentId}/units/${target.units[0].unitId}`,
      ),
    ).send({
      name: 'Edit Serial Target Renamed',
      targetKind: 'EQUIPMENT',
      serialNumber: owner.units[0].serialNumber,
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');

    // The failed save rolled the whole write back, name included.
    const stored = await EquipmentModel.findOne({ equipmentId: target.equipmentId });
    expect(stored!.name).toBe('Edit Serial Target');
    expect(stored!.units[0].serialNumber).toBe(target.units[0].serialNumber);
  });

  test('returns 404 for a unit that is not in the catalog', async () => {
    const { equipmentId } = await registerEquipment('Missing Edit Item', 1);
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipmentId}/units/not-a-real-unit`,
      ),
    ).send({ name: 'Whatever', targetKind: 'EQUIPMENT', serialNumber: 'SN-NOT-REAL' });
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('EQUIPMENT_UNIT_NOT_FOUND');
  });

  test('saving the same serial again is allowed', async () => {
    const { equipmentId, units } = await registerEquipment('Same Serial Save', 1);
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipmentId}/units/${units[0].unitId}`,
      ),
    ).send({
      name: 'Same Serial Save Renamed',
      targetKind: 'EQUIPMENT',
      serialNumber: units[0].serialNumber,
    });
    expect(r.status).toBe(200);
    expect(r.body.data.serialNumber).toBe(units[0].serialNumber);
  });

  test('edits only the targeted unit in a multi-unit catalog', async () => {
    const { equipmentId, units } = await registerEquipment('Multi Unit Edit', 2);
    const [first, second] = units;
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipmentId}/units/${second.unitId}`,
      ),
    ).send({
      name: 'Multi Unit Edit Renamed',
      targetKind: 'EQUIPMENT',
      serialNumber: 'SN-MULTI-EDIT-002',
    });
    expect(r.status).toBe(200);

    const stored = await EquipmentModel.findOne({ equipmentId });
    expect(stored!.name).toBe('Multi Unit Edit Renamed');
    expect(stored!.units.find((u) => u.unitId === first.unitId)!.serialNumber).toBe(first.serialNumber);
    expect(stored!.units.find((u) => u.unitId === second.unitId)!.serialNumber).toBe('SN-MULTI-EDIT-002');
  });

  test('clears a serial from an equipment item', async () => {
    const { equipmentId, units } = await registerEquipment('Clearable Serial', 1);
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipmentId}/units/${units[0].unitId}`,
      ),
    ).send({
      name: 'Clearable Serial Renamed',
      targetKind: 'EQUIPMENT',
      serialNumber: '',
    });
    expect(r.status).toBe(200);
    expect(r.body.data.serialNumber).toBeUndefined();

    const stored = await EquipmentModel.findOne({ equipmentId });
    expect(stored!.units[0].serialNumber).toBeUndefined();
  });
});

describe('changing an item between registries', () => {
  test('renames an apparatus catalog and changes its category in place', async () => {
    const apparatus = await registerApparatus('Editable Beaker', 2);
    const list = await asStaff(request(app).get('/api/apparatus-categories'));
    const next = list.body.data.find((c: any) => c.categoryId !== apparatus.categoryId);
    expect(next).toBeTruthy();

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/APPARATUS/${apparatus.apparatusId}/units/${apparatus.units[0].unitId}`,
      ),
    ).send({
      name: 'Edited Beaker',
      targetKind: 'APPARATUS',
      categoryId: next.categoryId,
    });
    expect(r.status).toBe(200);
    expect(r.body.data.moved).toBe(false);
    expect(r.body.data.itemId).toBe(apparatus.apparatusId);
    expect(r.body.data.code).toBe(apparatus.units[0].code);

    const stored = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
    expect(stored!.name).toBe('Edited Beaker');
    expect(stored!.categoryId).toBe(next.categoryId);
    expect(stored!.category).toBe(next.name);
    expect(stored!.units).toHaveLength(2);
  });

  test('moves an equipment item into apparatus with a category-prefixed code and archives an empty source', async () => {
    const equipment = await registerEquipment('Convertible Microscope', 1);
    const oldUnit = equipment.units[0];
    const categoryId = await firstCategoryId();
    const categories = await asStaff(request(app).get('/api/apparatus-categories'));
    const category = categories.body.data.find((c: any) => c.categoryId === categoryId);

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipment.equipmentId}/units/${oldUnit.unitId}`,
      ),
    ).send({
      name: 'Converted Beaker',
      targetKind: 'APPARATUS',
      categoryId,
    });
    expect(r.status).toBe(200);
    expect(r.body.data.moved).toBe(true);
    expect(r.body.data.itemKind).toBe('APPARATUS');
    expect(r.body.data.itemId).not.toBe(equipment.equipmentId);
    expect(r.body.data.code).toMatch(new RegExp(`^${category.codePrefix}-\\d{4}$`));
    expect(r.body.data.catalogCode).toMatch(/^APPG-\d{4}$/);
    expect(r.body.data.serialNumber).toBeUndefined();

    const source = await EquipmentModel.findOne({ equipmentId: equipment.equipmentId });
    expect(source!.units).toHaveLength(0);
    expect(source!.active).toBe(false);
    expect(source!.archivedAt).toBeTruthy();

    const target = await ApparatusModel.findOne({ apparatusId: r.body.data.itemId });
    expect(target!.name).toBe('Converted Beaker');
    expect(target!.categoryId).toBe(categoryId);
    expect(target!.units).toHaveLength(1);
    expect(target!.units[0].code).toBe(r.body.data.code);
    expect(target!.units[0].status).toBe('AVAILABLE');
    expect(target!.units[0].serialNumber).toBeUndefined();

    const fresh = await asStaff(request(app).get(`/api/inventory/barcode/${r.body.data.code}`));
    expect(fresh.status).toBe(200);
    expect(fresh.body.data.borrowable).toBe(true);
    const old = await asStaff(request(app).get(`/api/inventory/barcode/${oldUnit.code}`));
    expect(old.status).toBe(404);
  });

  test('moving one item out of a multi-unit equipment catalog leaves the rest active', async () => {
    const equipment = await registerEquipment('Convertible Multi Unit', 2);
    const [moving, staying] = equipment.units;
    const categoryId = await firstCategoryId();

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipment.equipmentId}/units/${moving.unitId}`,
      ),
    ).send({ name: 'Converted Multi Beaker', targetKind: 'APPARATUS', categoryId });
    expect(r.status).toBe(200);

    const source = await EquipmentModel.findOne({ equipmentId: equipment.equipmentId });
    expect(source!.active).toBe(true);
    expect(source!.units).toHaveLength(1);
    expect(source!.units[0].unitId).toBe(staying.unitId);
    expect(source!.units[0].serialNumber).toBe(staying.serialNumber);
  });

  test('moves an apparatus item into equipment with a required serial', async () => {
    const apparatus = await registerApparatus('Convertible Flask', 2);
    const [moving, staying] = apparatus.units;
    await ApparatusModel.updateOne(
      { apparatusId: apparatus.apparatusId, 'units.unitId': moving.unitId },
      { $set: { 'units.$.condition': 'FAIR', 'units.$.notes': 'Handle with care' } },
    );

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/APPARATUS/${apparatus.apparatusId}/units/${moving.unitId}`,
      ),
    ).send({
      name: 'Converted Instrument',
      targetKind: 'EQUIPMENT',
      serialNumber: '  SN-CONVERT-001  ',
    });
    expect(r.status).toBe(200);
    expect(r.body.data.moved).toBe(true);
    expect(r.body.data.itemKind).toBe('EQUIPMENT');
    expect(r.body.data.code).toMatch(/^EQ-\d{4}$/);
    expect(r.body.data.catalogCode).toMatch(/^EQG-\d{4}$/);
    expect(r.body.data.serialNumber).toBe('SN-CONVERT-001');

    const source = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
    expect(source!.units).toHaveLength(1);
    expect(source!.units[0].unitId).toBe(staying.unitId);

    const target = await EquipmentModel.findOne({ equipmentId: r.body.data.itemId });
    expect(target!.active).toBe(true);
    expect(target!.units).toHaveLength(1);
    expect(target!.units[0].serialNumber).toBe('SN-CONVERT-001');
    expect(target!.units[0].status).toBe('AVAILABLE');
    expect(target!.units[0].condition).toBe('FAIR');
    expect(target!.units[0].notes).toBe('Handle with care');

    const fresh = await asStaff(request(app).get(`/api/inventory/barcode/${r.body.data.code}`));
    expect(fresh.status).toBe(200);
    expect(fresh.body.data.borrowable).toBe(true);
    const old = await asStaff(request(app).get(`/api/inventory/barcode/${moving.code}`));
    expect(old.status).toBe(404);
  });

  test('moves an apparatus item into equipment without a serial', async () => {
    const apparatus = await registerApparatus('Unserialized Instrument', 1);
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/APPARATUS/${apparatus.apparatusId}/units/${apparatus.units[0].unitId}`,
      ),
    ).send({
      name: 'Unserialized Instrument',
      targetKind: 'EQUIPMENT',
    });
    expect(r.status).toBe(200);
    expect(r.body.data.moved).toBe(true);
    expect(r.body.data.itemKind).toBe('EQUIPMENT');
    expect(r.body.data.code).toMatch(/^EQ-\d{4}$/);
    expect(r.body.data.serialNumber).toBeUndefined();

    const target = await EquipmentModel.findOne({ equipmentId: r.body.data.itemId });
    expect(target!.active).toBe(true);
    expect(target!.units).toHaveLength(1);
    expect(target!.units[0].serialNumber).toBeUndefined();

    const source = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
    expect(source!.units).toHaveLength(0);
  });

  test('a move to equipment rejects a serial already used elsewhere', async () => {
    const owner = await registerEquipment('Move Serial Owner', 1);
    const apparatus = await registerApparatus('Move Serial Source', 2);
    const before = await EquipmentModel.countDocuments({});

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/APPARATUS/${apparatus.apparatusId}/units/${apparatus.units[0].unitId}`,
      ),
    ).send({
      name: 'Move Serial Target',
      targetKind: 'EQUIPMENT',
      serialNumber: owner.units[0].serialNumber,
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');

    // The failed transaction left the apparatus untouched and created no catalog.
    const source = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
    expect(source!.units).toHaveLength(2);
    expect(await EquipmentModel.countDocuments({})).toBe(before);
  });

  test('a borrowed item cannot be moved', async () => {
    const apparatus = await registerApparatus('Borrowed Beaker', 1);
    await ApparatusModel.updateOne(
      { apparatusId: apparatus.apparatusId },
      { $set: { 'units.0.status': 'BORROWED' } },
    );

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/APPARATUS/${apparatus.apparatusId}/units/${apparatus.units[0].unitId}`,
      ),
    ).send({
      name: 'Borrowed Beaker Moved',
      targetKind: 'EQUIPMENT',
      serialNumber: 'SN-BORROWED-MOVE',
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');

    const source = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
    expect(source!.units).toHaveLength(1);
    expect(source!.units[0].status).toBe('BORROWED');
    expect(await EquipmentModel.findOne({ 'units.serialNumber': 'SN-BORROWED-MOVE' })).toBeNull();
  });

  test('archived equipment cannot be moved', async () => {
    const equipment = await registerEquipment('Archived Mover', 1);
    await asAdmin(request(app).patch(`/api/equipment/${equipment.equipmentId}/archive`)).send();
    const categoryId = await firstCategoryId();

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipment.equipmentId}/units/${equipment.units[0].unitId}`,
      ),
    ).send({ name: 'Archived Move Target', targetKind: 'APPARATUS', categoryId });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');

    const source = await EquipmentModel.findOne({ equipmentId: equipment.equipmentId });
    expect(source!.active).toBe(false);
    expect(source!.units).toHaveLength(1);

    // Being archived blocks a move, not correcting the item's own fields.
    const edit = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipment.equipmentId}/units/${equipment.units[0].unitId}`,
      ),
    ).send({
      name: 'Archived Mover Renamed',
      targetKind: 'EQUIPMENT',
      serialNumber: equipment.units[0].serialNumber,
    });
    expect(edit.status).toBe(200);
    const edited = await EquipmentModel.findOne({ equipmentId: equipment.equipmentId });
    expect(edited!.name).toBe('Archived Mover Renamed');
    expect(edited!.units[0].serialNumber).toBe(equipment.units[0].serialNumber);
  });

  test('a move to apparatus requires a category', async () => {
    const equipment = await registerEquipment('No Category Mover', 1);
    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/EQUIPMENT/${equipment.equipmentId}/units/${equipment.units[0].unitId}`,
      ),
    ).send({ name: 'No Category Target', targetKind: 'APPARATUS' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');

    const source = await EquipmentModel.findOne({ equipmentId: equipment.equipmentId });
    expect(source!.active).toBe(true);
    expect(source!.units).toHaveLength(1);
  });

  test('renaming apparatus keeps a retired current category without resolving it again', async () => {
    const category = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Retired Rename Category',
    });
    expect(category.status).toBe(201);
    const apparatus = await registerApparatus(
      'Retired Category Beaker',
      1,
      category.body.data.categoryId,
    );
    await asAdmin(
      request(app).patch(
        `/api/apparatus-categories/${category.body.data.categoryId}/deactivate`,
      ),
    ).send();

    const r = await asStaff(
      request(app).patch(
        `/api/inventory/items/APPARATUS/${apparatus.apparatusId}/units/${apparatus.units[0].unitId}`,
      ),
    ).send({
      name: 'Retired Category Beaker Renamed',
      targetKind: 'APPARATUS',
      categoryId: category.body.data.categoryId,
    });
    expect(r.status).toBe(200);
    expect(r.body.data.moved).toBe(false);

    const stored = await ApparatusModel.findOne({ apparatusId: apparatus.apparatusId });
    expect(stored!.name).toBe('Retired Category Beaker Renamed');
    expect(stored!.categoryId).toBe(category.body.data.categoryId);
  });
});

describe('apparatus categories are a controlled vocabulary', () => {
  test('the default disciplines are seeded and readable by STAFF', async () => {
    const r = await asStaff(request(app).get('/api/apparatus-categories'));
    expect(r.status).toBe(200);
    const names = r.body.data.map((c: any) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Chemistry', 'Biology', 'Physics', 'General Laboratory']));
    expect(r.body.data.every((c: any) => c.active === true)).toBe(true);
  });

  test('apparatus stores the resolved categoryId and a name snapshot', async () => {
    const list = await asStaff(request(app).get('/api/apparatus-categories'));
    const chemistry = list.body.data.find((c: any) => c.name === 'Chemistry');

    const r = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Borosilicate Beaker 250 ml',
      categoryId: chemistry.categoryId,
      // Legacy clients could still send this; apparatus must ignore it.
      trackingMethod: 'QUANTITY',
    });
    expect(r.status).toBe(201);
    expect(r.body.data.categoryId).toBe(chemistry.categoryId);
    expect(r.body.data.category).toBe('Chemistry');
    expect(r.body.data.trackingMethod).toBe('INDIVIDUAL');

    // Apparatus has no serial: a stray serial on the raw body is ignored.
    await asStaff(request(app).post(`/api/apparatus/${r.body.data.apparatusId}/units`)).send({
      count: 1,
      serials: ['NOT-AN-APPARATUS-SERIAL'],
    });
    const stored = await ApparatusModel.findOne({ apparatusId: r.body.data.apparatusId });
    expect(stored!.units[0].serialNumber).toBeUndefined();

    // The snapshot reaches the combined inventory list for apparatus only.
    const items = await asStaff(request(app).get('/api/inventory/items?kind=APPARATUS'));
    const row = items.body.data.find((x: any) => x.itemId === r.body.data.apparatusId);
    expect(row.categoryId).toBe(chemistry.categoryId);
    expect(row.trackingMethod).toBe('INDIVIDUAL');

    const eqItems = await asStaff(request(app).get('/api/inventory/items?kind=EQUIPMENT'));
    expect(eqItems.body.data.every((x: any) => x.categoryId === undefined)).toBe(true);
    expect(eqItems.body.data.every((x: any) => x.trackingMethod === undefined)).toBe(true);
  });

  test('an unknown categoryId is refused, and free text is not accepted', async () => {
    const unknown = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Nowhere Item', categoryId: newId(),
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');

    // A name is not a categoryId. zod wants a string, so the service refuses it.
    const freeText = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Free Text Item', category: 'Glassware',
    });
    expect(freeText.status).toBe(400);
  });

  test('a retired category is refused for new apparatus but keeps old records', async () => {
    const created = await asAdmin(request(app).post('/api/apparatus-categories')).send({
      name: 'Metrology', description: 'Calibrated measuring stock.',
    });
    expect(created.status).toBe(201);

    const dup = await asAdmin(request(app).post('/api/apparatus-categories')).send({ name: 'Metrology' });
    expect(dup.status).toBe(409);

    const retired = await asAdmin(
      request(app).patch(`/api/apparatus-categories/${created.body.data.categoryId}/deactivate`),
    ).send();
    expect(retired.status).toBe(200);

    const blocked = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Caliper', categoryId: created.body.data.categoryId,
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');

    // The default picker no longer offers it, but the row is still readable.
    const active = await asStaff(request(app).get('/api/apparatus-categories'));
    expect(active.body.data.map((c: any) => c.name)).not.toContain('Metrology');
    const all = await asStaff(request(app).get('/api/apparatus-categories?includeInactive=true'));
    expect(all.body.data.map((c: any) => c.name)).toContain('Metrology');
  });

  test('only an ADMIN can add a category', async () => {
    const byStaff = await asStaff(request(app).post('/api/apparatus-categories')).send({ name: 'Staff Idea' });
    expect(byStaff.status).toBe(403);
    const stored = await ApparatusCategoryModel.findOne({ name: 'Staff Idea' });
    expect(stored).toBeNull();
  });

  test('the seeded discipline list is idempotent', async () => {
    const before = await ApparatusCategoryModel.countDocuments({});
    const result = await ApparatusCategoryService.ensureSeeded();
    expect(result.seeded).toBe(false);
    expect(await ApparatusCategoryModel.countDocuments({})).toBe(before);
  });

  test('the picker always has an Other escape hatch and it is pre-seeded', async () => {
    const r = await asStaff(request(app).get('/api/apparatus-categories'));
    expect(r.body.data.map((c: any) => c.name)).toContain('Other');
  });

  test('Other creates a real category once, then reuses it', async () => {
    const first = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Beaker 100 ml', categoryId: 'OTHER', otherCategory: 'Glassware',
    });
    expect(first.status).toBe(201);
    expect(first.body.data.category).toBe('Glassware');
    const glasswareId = first.body.data.categoryId;
    expect(glasswareId).not.toBe('OTHER');

    // Typed again, with different spacing and case: same row, not a near-duplicate.
    const second = await asStaff(request(app).post('/api/apparatus')).send({
      name: 'Beaker 250 ml', categoryId: 'OTHER', otherCategory: '  glassware  ',
    });
    expect(second.status).toBe(201);
    expect(second.body.data.categoryId).toBe(glasswareId);

    const named = await ApparatusCategoryModel.find({ name: 'Glassware' });
    expect(named.length).toBe(1);
    // Anyone can widen the vocabulary; the audit trail records who.
    const audit = await AuditLogModel.find({ action: 'APPARATUS_CATEGORY_CREATE', entityId: glasswareId });
    expect(audit.length).toBe(1);
  });

  test('Other without a name is refused', async () => {
    const blank = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Nameless Item', categoryId: 'OTHER', otherCategory: '   ',
    });
    expect(blank.status).toBe(400);

    const tooShort = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Short Name Item', categoryId: 'OTHER', otherCategory: 'x',
    });
    expect(tooShort.status).toBe(400);
    expect(tooShort.body.error.code).toBe('APPARATUS_CATEGORY_INVALID');
  });

  test('the sentinel is never persisted as a categoryId', async () => {
    const r = await asAdmin(request(app).post('/api/apparatus')).send({
      name: 'Sentinel Probe', categoryId: 'OTHER', otherCategory: 'Metrology Supplies',
    });
    expect(r.body.data.categoryId).not.toBe('OTHER');
    const stored = await ApparatusModel.findOne({ apparatusId: r.body.data.apparatusId });
    expect(stored!.categoryId).not.toBe('OTHER');
    expect(stored!.category).toBe('Metrology Supplies');
  });
});

describe('barcode resolver', () => {
  test('a catalog code is still rejected with an explanation', async () => {
    const { code } = await registerEquipment('Batch Not Item', 1);
    const r = await asStaff(request(app).get(`/api/inventory/barcode/${code}`));
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('INVALID_BARCODE');
    expect(await BarcodeService.lookup('NOPE-0001').catch((e) => e.message)).toBeTruthy();
  });
});