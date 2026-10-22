import mongoose from 'mongoose';
import request from 'supertest';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';

// Integration tests run against a dedicated local test DB.
// Set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/labtrack_test before running.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let adminToken = '';
let staffToken = '';
let adminPublicId = '';
let staffPublicId = '';
let disabledPublicId = '';

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();

  const admin = await UserModel.create({
    publicId: newId(), fullName: 'Reset Admin', idNumber: 'RESETADMIN', email: 'reset.admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  adminPublicId = admin.publicId;
  const staff = await UserModel.create({
    publicId: newId(), fullName: 'Reset Staff', idNumber: 'RESETSTAFF', email: 'reset.staff@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
  });
  staffPublicId = staff.publicId;
  const disabled = await UserModel.create({
    publicId: newId(), fullName: 'Disabled Staff', idNumber: 'RESETDISABLED', email: 'reset.disabled@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: false,
  });
  disabledPublicId = disabled.publicId;

  const adminLogin = await request(app).post('/api/auth/login')
    .send({ email: 'reset.admin@labtrack.local', password: 'password123' });
  adminToken = adminLogin.body.data.token;
  const staffLogin = await request(app).post('/api/auth/login')
    .send({ email: 'reset.staff@labtrack.local', password: 'password123' });
  staffToken = staffLogin.body.data.token;
});

afterAll(async () => { await mongoose.disconnect(); });

const asAdmin = (r: request.Test) => r.set('Authorization', `Bearer ${adminToken}`);
const asStaff = (r: request.Test) => r.set('Authorization', `Bearer ${staffToken}`);

describe('admin password reset', () => {
  test('staff cannot reset another account → 403 FORBIDDEN', async () => {
    const r = await asStaff(request(app).post(`/api/users/${staffPublicId}/reset-password`))
      .send({ newPassword: 'newpassword123' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
  });

  test('admin cannot use the reset route on their own account', async () => {
    const r = await asAdmin(request(app).post(`/api/users/${adminPublicId}/reset-password`))
      .send({ newPassword: 'newpassword123' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('USER_CANNOT_RESET_OWN_PASSWORD');
  });

  test('unknown user → 404 NOT_FOUND', async () => {
    const r = await asAdmin(request(app).post('/api/users/no-such-user/reset-password'))
      .send({ newPassword: 'newpassword123' });
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
  });

  test('short new password → 400 VALIDATION_ERROR', async () => {
    const r = await asAdmin(request(app).post(`/api/users/${staffPublicId}/reset-password`))
      .send({ newPassword: 'short' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('admin sets a new staff password; old password stops working', async () => {
    const r = await asAdmin(request(app).post(`/api/users/${staffPublicId}/reset-password`))
      .send({ newPassword: 'replacedpass1' });
    expect(r.status).toBe(200);

    const oldLogin = await request(app).post('/api/auth/login')
      .send({ email: 'reset.staff@labtrack.local', password: 'password123' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/auth/login')
      .send({ email: 'reset.staff@labtrack.local', password: 'replacedpass1' });
    expect(newLogin.status).toBe(200);
  });

  test('admin can reset a disabled account, but it still cannot sign in', async () => {
    const r = await asAdmin(request(app).post(`/api/users/${disabledPublicId}/reset-password`))
      .send({ newPassword: 'disabledpass1' });
    expect(r.status).toBe(200);

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'reset.disabled@labtrack.local', password: 'disabledpass1' });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('AUTH_ACCOUNT_DISABLED');
  });
});
