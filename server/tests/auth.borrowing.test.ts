import request from 'supertest';
import mongoose from 'mongoose';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

// Integration tests run against a dedicated local test DB.
// Set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/labtrack_test before running.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  await UserModel.create({
    publicId: newId(), fullName: 'Test Admin', username: 'admin', email: 'admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  await UserModel.create({
    publicId: newId(), fullName: 'Disabled Staff', username: 'disabled', email: 'disabled@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: false,
  });
});

afterAll(async () => { await mongoose.disconnect(); });

async function loginAs(identifier: string, password = 'password123') {
  const body = identifier.includes('@') ? { email: identifier, password } : { username: identifier, password };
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
      .send({ fullName: 'Staff One', username: 'staff1', email: 'staff1@labtrack.local', password: 'password123', role: 'STAFF' });
    const staff = await loginAs('staff1');
    const r = await request(app).get('/api/audit').set('Authorization', `Bearer ${staff.body.data.token}`);
    expect(r.status).toBe(403);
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
