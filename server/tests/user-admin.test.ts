import mongoose from 'mongoose';
import request from 'supertest';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { UserService } from '../src/services/UserService';

// Integration tests run against a dedicated local test DB.
// Set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/labtrack_test before running.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

let adminToken = '';
let adminPublicId = '';
let staffPublicId = '';

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  const admin = await UserModel.create({
    publicId: newId(), fullName: 'Edit Admin', idNumber: 'EDITADMIN', email: 'edit.admin@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  adminPublicId = admin.publicId;
  const staff = await UserModel.create({
    publicId: newId(), fullName: 'Edit Staff', idNumber: 'EDITSTAFF', email: 'edit.staff@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
  });
  staffPublicId = staff.publicId;
  const login = await request(app).post('/api/auth/login')
    .send({ email: 'edit.admin@labtrack.local', password: 'password123' });
  adminToken = login.body.data.token;
});

afterAll(async () => { await mongoose.disconnect(); });

const auth = (r: request.Test) => r.set('Authorization', `Bearer ${adminToken}`);

describe('admin user edit', () => {
  test('public staff registration waits for admin approval', async () => {
    const registered = await request(app).post('/api/auth/register').send({
      fullName: 'Pending Staff',
      idNumber: 'PENDING1',
      email: 'pending1@labtrack.local',
      password: 'password123',
    });
    expect(registered.status).toBe(201);
    expect(registered.body.data.pendingApproval).toBe(true);
    expect(registered.body.data.token).toBeUndefined();

    const blocked = await request(app).post('/api/auth/login').send({
      email: 'pending1@labtrack.local',
      password: 'password123',
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('AUTH_ACCOUNT_PENDING');

    const pending = await UserModel.findOne({ idNumber: 'PENDING1' }).lean();
    const approved = await auth(request(app).patch(`/api/users/${pending!.publicId}/approve`));
    expect(approved.status).toBe(200);
    expect(approved.body.data).toMatchObject({
      role: 'STAFF',
      active: true,
      approvalPending: false,
    });

    const login = await request(app).post('/api/auth/login').send({
      email: 'pending1@labtrack.local',
      password: 'password123',
    });
    expect(login.status).toBe(200);
  });

  test('update name and email → 200 with updated user', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ fullName: 'Edited Staff', email: 'edited.staff@labtrack.local' });
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.data.fullName).toBe('Edited Staff');
    expect(r.body.data.email).toBe('edited.staff@labtrack.local');
  });
  test('sets a plantilla position and rejects an unknown one', async () => {
    const saved = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ position: 'Administrative Aide III' });
    expect(saved.status).toBe(200);
    expect(saved.body.data.position).toBe('Administrative Aide III');

    const rejected = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ position: 'Administrative Aide VII' });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('promote to admin → 200', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`)).send({ role: 'ADMIN' });
    expect(r.status).toBe(200);
    expect(r.body.data.role).toBe('ADMIN');
    // Demote back so later guard tests see a single admin.
    await auth(request(app).put(`/api/users/${staffPublicId}`)).send({ role: 'STAFF' });
  });
  test('duplicate email → 409 CONFLICT', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ email: 'edit.admin@labtrack.local' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });
  test('update ID number → 200, normalized, and usable for login', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ idNumber: 'edit-9001' });
    expect(r.status).toBe(200);
    expect(r.body.data.idNumber).toBe('EDIT-9001');
    const login = await request(app).post('/api/auth/login')
      .send({ idNumber: 'EDIT-9001', password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.data.user.idNumber).toBe('EDIT-9001');
  });
  test('duplicate ID number → 409 CONFLICT', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ idNumber: 'editadmin' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });
  test('invalid ID number → 400 VALIDATION_ERROR', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`))
      .send({ idNumber: 'bad id!' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('unknown user → 404', async () => {
    const r = await auth(request(app).put('/api/users/no-such-id')).send({ fullName: 'Ghost' });
    expect(r.status).toBe(404);
  });
  test('invalid email → 400 VALIDATION_ERROR', async () => {
    const r = await auth(request(app).put(`/api/users/${staffPublicId}`)).send({ email: 'bad' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('cannot change your own role → 403 USER_CANNOT_CHANGE_OWN_ROLE', async () => {
    const r = await auth(request(app).put(`/api/users/${adminPublicId}`)).send({ role: 'STAFF' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('USER_CANNOT_CHANGE_OWN_ROLE');
  });
  test('cannot demote the last active admin → 403 USER_LAST_ADMIN', async () => {
    await expect(UserService.updateStaff(adminPublicId, { role: 'STAFF' }, 'someone-else'))
      .rejects.toMatchObject({ code: 'USER_LAST_ADMIN' });
  });
  test('staff cannot edit users → 403', async () => {
    const staffLogin = await request(app).post('/api/auth/login')
      .send({ email: 'edited.staff@labtrack.local', password: 'password123' });
    const r = await request(app).put(`/api/users/${adminPublicId}`)
      .set('Authorization', `Bearer ${staffLogin.body.data.token}`)
      .send({ fullName: 'Hacked' });
    expect(r.status).toBe(403);
  });
  test('cannot disable your own account', async () => {
    await expect(UserService.setActive(adminPublicId, false, adminPublicId))
      .rejects.toMatchObject({ code: 'USER_CANNOT_DISABLE_SELF' });
  });
  test('cannot disable the last active admin', async () => {
    await expect(UserService.setActive(adminPublicId, false, 'someone-else'))
      .rejects.toMatchObject({ code: 'USER_LAST_ADMIN' });
  });
  test('demotion applies to a token issued before the change', async () => {
    await UserModel.create({
      publicId: newId(), fullName: 'Temp Admin', idNumber: 'TEMPADMIN', email: 'temp.admin@labtrack.local',
      passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
    });
    const login = await request(app).post('/api/auth/login')
      .send({ email: 'temp.admin@labtrack.local', password: 'password123' });
    const token = login.body.data.token;
    const target = await UserModel.findOne({ idNumber: 'TEMPADMIN' });
    const demoted = await auth(request(app).put(`/api/users/${target!.publicId}`)).send({ role: 'STAFF' });
    expect(demoted.status).toBe(200);
    const r = await request(app).get('/api/audit').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(403);
  });
  test('password reset invalidates tokens issued before it', async () => {
    const user = await UserModel.create({
      publicId: newId(), fullName: 'Reset Target', idNumber: 'RESETTARGET', email: 'reset.target@labtrack.local',
      passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
    });
    const login = await request(app).post('/api/auth/login')
      .send({ email: 'reset.target@labtrack.local', password: 'password123' });
    const token = login.body.data.token;
    const reset = await auth(request(app).post(`/api/users/${user.publicId}/reset-password`))
      .send({ newPassword: 'brandnewpass1' });
    expect(reset.status).toBe(200);
    const r = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(401);
    const relogin = await request(app).post('/api/auth/login')
      .send({ email: 'reset.target@labtrack.local', password: 'brandnewpass1' });
    expect(relogin.status).toBe(200);
  });
  test('active flag must be a boolean', async () => {
    const r = await auth(request(app).patch(`/api/users/${staffPublicId}/active`))
      .send({ active: 'false' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
});
