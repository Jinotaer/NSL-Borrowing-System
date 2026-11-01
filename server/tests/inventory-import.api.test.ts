import request from 'supertest';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { EquipmentModel } from '../src/models/Equipment';
import { ApparatusModel } from '../src/models/Apparatus';
import { ChemicalModel } from '../src/models/Chemical';
import { ApparatusCategoryModel } from '../src/models/ApparatusCategory';
import { ApparatusCategoryService } from '../src/services/ApparatusCategoryService';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let token = '';

const payload = (kind: string, fileName: string, rows: (string | number)[][]) => ({
  kind,
  fileName,
  data: Buffer.from(rows.map((cells) => cells.join(',')).join('\n')).toString('base64'),
});

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  await UserModel.create({
    publicId: newId(), fullName: 'Import Staff', idNumber: 'IMP1', email: 'import@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
  });
  const login = await request(app).post('/api/auth/login').send({ idNumber: 'IMP1', password: 'password123' });
  token = login.body.data.token;
  await ApparatusCategoryService.ensureSeeded();
});

afterAll(async () => { await mongoose.disconnect(); });

const post = (path: string, body: string | object) =>
  request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);

test('preview does not write, commit creates one equipment item per row', async () => {
  const file = payload('EQUIPMENT', 'equipment.csv', [
    ['Name', 'Serial Number', 'Supplier', 'Date In'],
    ['Microscope', 'IMP-SN-1', 'Acme', '2026-01-15'],
  ]);

  const preview = await post('/api/inventory/import/preview', file);
  expect(preview.status).toBe(200);
  expect(preview.body.data.readyCount).toBe(1);
  expect(await EquipmentModel.countDocuments()).toBe(0);

  const commit = await post('/api/inventory/import/commit', file);
  expect(commit.status).toBe(201);
  expect(commit.body.data).toMatchObject({ created: 1, failed: [] });
  expect(commit.body.data.labels).toEqual([
    { code: expect.stringMatching(/^EQ-/), name: 'Microscope', serialNumber: 'IMP-SN-1' },
  ]);

  const equipment = await EquipmentModel.findOne({ name: 'Microscope' }).lean();
  expect(equipment?.units[0].serialNumber).toBe('IMP-SN-1');
  expect(equipment?.supplier).toBe('Acme');
  expect(equipment?.dateIn).toBe('2026-01-15');
});

test('apparatus import is verified and available immediately; chemical import keeps supplier and date in', async () => {
  const category = await ApparatusCategoryModel.findOne({ active: true }).lean();
  const apparatus = await post('/api/inventory/import/commit', payload('APPARATUS', 'apparatus.csv', [
    ['Name', 'Category', 'Quantity', 'Unit'],
    ['Beaker', category!.name, '12', 'pieces'],
  ]));
  expect(apparatus.status).toBe(201);
  expect(apparatus.body.data).toMatchObject({ created: 1, failed: [] });
  expect(apparatus.body.data.labels).toEqual([
    { code: expect.stringMatching(/^[A-Z]{2}-\d+$/), name: 'Beaker' },
  ]);
  const group = await ApparatusModel.findOne({ name: 'Beaker' }).lean();
  expect(group?.group.openingVerifiedAt).toBeDefined();
  expect(group?.group.quantities).toMatchObject({ available: 12, pending: 0 });

  const chemical = await post('/api/inventory/import/commit', payload('CHEMICAL', 'chemicals.csv', [
    ['Name', 'Form', 'Package Label', 'Package Size', 'Supplier', 'Date In'],
    ['Hydrochloric Acid', 'Liquid', 'Bottle', '500 mL', 'Acme', '2026-02-01'],
  ]));
  expect(chemical.status).toBe(201);
  expect(chemical.body.data).toMatchObject({ created: 1, failed: [] });
  expect(chemical.body.data.labels).toEqual([
    { code: expect.stringMatching(/^CHM-/), name: 'Hydrochloric Acid' },
  ]);
  const row = await ChemicalModel.findOne({ name: 'Hydrochloric Acid' }).lean();
  expect(row).toMatchObject({ supplier: 'Acme', dateIn: '2026-02-01', remainingMilli: 500_000 });
});

test('apparatus import accepts a Disposable condition as the catalog flag', async () => {
  const category = await ApparatusCategoryModel.findOne({ active: true }).lean();
  const res = await post('/api/inventory/import/commit', payload('APPARATUS', 'disposable.csv', [
    ['Name', 'Category', 'Quantity', 'Condition'],
    ['Pipette Tips', category!.name, '25', 'Disposable'],
  ]));

  expect(res.status).toBe(201);
  expect(res.body.data).toMatchObject({ created: 1, failed: [] });
  const catalog = await ApparatusModel.findOne({ name: 'Pipette Tips' }).lean();
  expect(catalog?.disposable).toBe(true);
  expect(catalog?.group.quantities).toMatchObject({ available: 25, pending: 0 });
});

test('commit skips apparatus duplicates in the file and records already in the registry', async () => {
  const category = await ApparatusCategoryModel.findOne({ active: true }).lean();
  const file = payload('APPARATUS', 'apparatus-dupes.csv', [
    ['Name', 'Category', 'Quantity', 'Unit'],
    ['Graduated Cylinder', category!.name, '4', 'pieces'],
    ['graduated cylinder', category!.name, '6', 'pieces'],
  ]);

  const first = await post('/api/inventory/import/commit', file);
  expect(first.body.data).toMatchObject({ created: 1 });
  expect(first.body.data.failed[0].message).toMatch(/Duplicate of row 2 in this file/i);
  expect(await ApparatusModel.countDocuments({ name: 'Graduated Cylinder' })).toBe(1);

  const preview = await post('/api/inventory/import/preview', file);
  expect(preview.body.data.readyCount).toBe(0);
  expect(preview.body.data.rows[0].errors.join(' ')).toMatch(/Already registered as/i);
});

test('commit skips a chemical that is already in the registry', async () => {
  const file = payload('CHEMICAL', 'chemical-dupes.csv', [
    ['Name', 'Form', 'Package Label', 'Package Size'],
    ['Methanol', 'Liquid', 'Bottle', '500 mL'],
  ]);

  const first = await post('/api/inventory/import/commit', file);
  expect(first.body.data).toMatchObject({ created: 1, failed: [] });

  const second = await post('/api/inventory/import/commit', file);
  expect(second.body.data).toMatchObject({ created: 0 });
  expect(second.body.data.failed[0].message).toMatch(/Already registered as CHM-/);
  expect(await ChemicalModel.countDocuments({ name: 'Methanol' })).toBe(1);
});

test('template download returns an xlsx workbook', async () => {
  const r = await request(app)
    .get('/api/inventory/import/template?kind=EQUIPMENT')
    .set('Authorization', `Bearer ${token}`)
    .buffer(true)
    .parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });

  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toContain('spreadsheetml.sheet');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(r.body as unknown as ArrayBuffer);
  expect(workbook.getWorksheet('Equipment')?.getRow(1).getCell(1).value).toBe('Name');
});
