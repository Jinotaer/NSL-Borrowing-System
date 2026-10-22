import mongoose from 'mongoose';
import request from 'supertest';
import { buildApp } from '../src/app';

// Integration tests run against a dedicated local test DB.
// Set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/labtrack_test before running.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

const ADMIN = {
  fullName: 'First Admin',
  idNumber: 'EMP-0001',
  email: 'first.admin@labtrack.local',
  password: 'password123',
};

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
});

afterAll(async () => { await mongoose.disconnect(); });

describe('first-run administrator setup', () => {
  test('setup-status reports needsSetup on an empty database', async () => {
    const r = await request(app).get('/api/auth/setup-status');
    expect(r.status).toBe(200);
    expect(r.body.data.needsSetup).toBe(true);
  });

  test('public registration is refused while the database is empty', async () => {
    const r = await request(app).post('/api/auth/register').send({
      fullName: 'Too Early', idNumber: 'EARLY-1', email: 'early@labtrack.local', password: 'password123',
    });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('SETUP_REQUIRED');
  });

  test('invalid setup body → 400 VALIDATION_ERROR', async () => {
    const r = await request(app).post('/api/auth/setup').send({
      fullName: 'A', idNumber: 'x', email: 'not-an-email', password: 'short',
    });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('setup creates the first ADMIN even when a role is supplied', async () => {
    const r = await request(app).post('/api/auth/setup').send({ ...ADMIN, role: 'STAFF' });
    expect(r.status).toBe(201);
    expect(r.body.success).toBe(true);
    expect(r.body.data.token).toBeDefined();
    expect(r.body.data.user).toMatchObject({
      fullName: ADMIN.fullName,
      idNumber: ADMIN.idNumber,
      email: ADMIN.email,
      role: 'ADMIN',
    });
  });

  test('setup-status flips to false once a user exists', async () => {
    const r = await request(app).get('/api/auth/setup-status');
    expect(r.status).toBe(200);
    expect(r.body.data.needsSetup).toBe(false);
  });

  test('a second setup is refused → 409 SETUP_ALREADY_COMPLETED', async () => {
    const r = await request(app).post('/api/auth/setup').send({
      fullName: 'Second Admin', idNumber: 'EMP-0002', email: 'second.admin@labtrack.local', password: 'password123',
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('SETUP_ALREADY_COMPLETED');
  });

  test('the new admin can sign in and read /auth/me', async () => {
    const login = await request(app).post('/api/auth/login')
      .send({ email: ADMIN.email, password: ADMIN.password });
    expect(login.status).toBe(200);
    const me = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.data.token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.role).toBe('ADMIN');
    expect(me.body.data.user.idNumber).toBe(ADMIN.idNumber);
  });

  test('public registration works after setup and still creates STAFF', async () => {
    const r = await request(app).post('/api/auth/register').send({
      fullName: 'Later Staff', idNumber: 'STAFF-1', email: 'later.staff@labtrack.local', password: 'password123',
    });
    expect(r.status).toBe(201);
    expect(r.body.data.user.role).toBe('STAFF');
  });
});
