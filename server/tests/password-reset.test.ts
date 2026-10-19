import mongoose from 'mongoose';
import request from 'supertest';
import { buildApp } from '../src/app';
import { UserModel } from '../src/models/User';
import { hashPassword } from '../src/auth/password';
import { newId } from '../src/utils/ids';
import { AuthService } from '../src/services/AuthService';
import { UserService } from '../src/services/UserService';
import { EmailService } from '../src/services/EmailService';

// Auto-mocked: capture the code instead of sending mail.
jest.mock('../src/services/EmailService');
const sendMock = EmailService.sendPasswordResetCode as jest.Mock;

// Integration tests run against a dedicated local test DB.
// Set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/labtrack_test before running.
const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/labtrack_test';
const app = buildApp();

const STAFF_EMAIL = 'reset.staff@labtrack.local';
const ADMIN_EMAIL = 'reset.admin@labtrack.local';
let adminPublicId = '';

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-32-chars-minimum-123456';
  await mongoose.connect(URI);
  await mongoose.connection.db!.dropDatabase();
  sendMock.mockResolvedValue(undefined);
  const admin = await UserModel.create({
    publicId: newId(), fullName: 'Reset Admin', idNumber: 'RESETADMIN', email: ADMIN_EMAIL,
    passwordHash: await hashPassword('password123'), role: 'ADMIN', active: true,
  });
  adminPublicId = admin.publicId;
  await UserModel.create({
    publicId: newId(), fullName: 'Reset Staff', idNumber: 'RESETSTAFF', email: STAFF_EMAIL,
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: true,
  });
  await UserModel.create({
    publicId: newId(), fullName: 'Locked Staff', idNumber: 'LOCKEDSTAFF', email: 'locked@labtrack.local',
    passwordHash: await hashPassword('password123'), role: 'STAFF', active: false,
  });
});

afterAll(async () => { await mongoose.disconnect(); });

function lastCode(): string {
  const calls = sendMock.mock.calls;
  return calls[calls.length - 1][1] as string;
}

describe('password reset (HTTP wiring)', () => {
  test('unknown email still returns 200 with the generic message', async () => {
    sendMock.mockClear();
    const r = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@labtrack.local' });
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.data.message).toMatch(/if an account exists/i);
    expect(sendMock).not.toHaveBeenCalled();
  });
  test('invalid email → 400 VALIDATION_ERROR', async () => {
    const r = await request(app).post('/api/auth/forgot-password').send({ email: 'not-an-email' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('malformed code → 400 VALIDATION_ERROR', async () => {
    const r = await request(app).post('/api/auth/reset-password')
      .send({ email: STAFF_EMAIL, code: 'abc', password: 'newpassword123' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('reset for unknown email → 400 AUTH_RESET_CODE_INVALID', async () => {
    const r = await request(app).post('/api/auth/reset-password')
      .send({ email: 'nobody@labtrack.local', code: '123456', password: 'newpassword123' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('AUTH_RESET_CODE_INVALID');
  });
});

describe('password reset (service flow)', () => {
  test('happy path: code emailed, reset works, new password logs in', async () => {
    sendMock.mockClear();
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(lastCode()).toMatch(/^\d{6}$/);
    const r = await AuthService.resetPassword(STAFF_EMAIL, lastCode(), 'brandnewpass1');
    expect(r.message).toMatch(/now log in/i);
    // New password works, old one does not.
    const login = await AuthService.login(STAFF_EMAIL, 'brandnewpass1');
    expect(login.token).toBeDefined();
    await expect(AuthService.login(STAFF_EMAIL, 'password123')).rejects.toMatchObject({ statusCode: 401 });
  });
  test('code is single-use', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    const code = lastCode();
    await AuthService.resetPassword(STAFF_EMAIL, code, 'anotherpass1');
    await expect(AuthService.resetPassword(STAFF_EMAIL, code, 'anotherpass2'))
      .rejects.toMatchObject({ code: 'AUTH_RESET_CODE_INVALID' });
  });
  test('wrong code → AUTH_RESET_CODE_INVALID and counts an attempt', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    await expect(AuthService.resetPassword(STAFF_EMAIL, '000000', 'anotherpass1'))
      .rejects.toMatchObject({ code: 'AUTH_RESET_CODE_INVALID' });
    const u = await UserModel.findOne({ email: STAFF_EMAIL }).exec();
    expect(u!.passwordResetAttempts).toBe(1);
  });
  test('expired code → AUTH_RESET_CODE_EXPIRED', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    const code = lastCode();
    await UserModel.updateOne({ email: STAFF_EMAIL }, { passwordResetExpires: new Date(Date.now() - 1000) }).exec();
    await expect(AuthService.resetPassword(STAFF_EMAIL, code, 'anotherpass1'))
      .rejects.toMatchObject({ code: 'AUTH_RESET_CODE_EXPIRED' });
  });
  test('too many wrong attempts → 429 AUTH_RESET_TOO_MANY_ATTEMPTS', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    const code = lastCode();
    for (let i = 0; i < 5; i++) {
      await expect(AuthService.resetPassword(STAFF_EMAIL, '000000', 'anotherpass1'))
        .rejects.toMatchObject({ code: 'AUTH_RESET_CODE_INVALID' });
    }
    await expect(AuthService.resetPassword(STAFF_EMAIL, code, 'anotherpass1'))
      .rejects.toMatchObject({ code: 'AUTH_RESET_TOO_MANY_ATTEMPTS', statusCode: 429 });
  });
  test('disabled account cannot use a reset code → 403 AUTH_ACCOUNT_DISABLED', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    const code = lastCode();
    await UserService.setActive((await UserModel.findOne({ email: STAFF_EMAIL }).exec())!.publicId, false, adminPublicId);
    await expect(AuthService.resetPassword(STAFF_EMAIL, code, 'anotherpass1'))
      .rejects.toMatchObject({ code: 'AUTH_ACCOUNT_DISABLED' });
    // And the disabled account cannot log in either.
    await expect(AuthService.login(STAFF_EMAIL, 'brandnewpass1'))
      .rejects.toMatchObject({ code: 'AUTH_ACCOUNT_DISABLED' });
    // Re-enable for other suites (fresh DB per file, but keep tidy).
    await UserService.setActive((await UserModel.findOne({ email: STAFF_EMAIL }).exec())!.publicId, true, adminPublicId);
  });
  test('disabled account forgot-password request still looks generic', async () => {
    sendMock.mockClear();
    const r = await AuthService.requestPasswordReset('locked@labtrack.local');
    expect(r.message).toMatch(/if an account exists/i);
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe('verify reset code (HTTP wiring)', () => {
  test('malformed code → 400 VALIDATION_ERROR', async () => {
    const r = await request(app).post('/api/auth/verify-reset-code')
      .send({ email: STAFF_EMAIL, code: 'abc' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  test('unknown email → 400 AUTH_RESET_CODE_INVALID', async () => {
    const r = await request(app).post('/api/auth/verify-reset-code')
      .send({ email: 'nobody@labtrack.local', code: '123456' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('AUTH_RESET_CODE_INVALID');
  });
});

describe('verify reset code (service flow)', () => {
  test('correct code verifies without being consumed', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    const code = lastCode();
    await expect(AuthService.verifyResetCode(STAFF_EMAIL, code)).resolves.toEqual({ valid: true });
    // Code still live: the final reset accepts it.
    await AuthService.resetPassword(STAFF_EMAIL, code, 'verifiedpass1');
    const login = await AuthService.login(STAFF_EMAIL, 'verifiedpass1');
    expect(login.token).toBeDefined();
  });
  test('wrong code fails verification and burns an attempt', async () => {
    await AuthService.requestPasswordReset(STAFF_EMAIL);
    await expect(AuthService.verifyResetCode(STAFF_EMAIL, '000000'))
      .rejects.toMatchObject({ code: 'AUTH_RESET_CODE_INVALID' });
    const u = await UserModel.findOne({ email: STAFF_EMAIL }).exec();
    expect(u!.passwordResetAttempts).toBe(1);
    // The real code still works afterwards.
    await AuthService.resetPassword(STAFF_EMAIL, lastCode(), 'verifiedpass2');
  });
  test('verify without an outstanding code returns AUTH_RESET_CODE_INVALID', async () => {
    await expect(AuthService.verifyResetCode('locked@labtrack.local', '123456'))
      .rejects.toMatchObject({ code: 'AUTH_RESET_CODE_INVALID' });
  });
});
describe('disable guards', () => {
  test('cannot disable your own account', async () => {
    await expect(UserService.setActive(adminPublicId, false, adminPublicId))
      .rejects.toMatchObject({ code: 'USER_CANNOT_DISABLE_SELF' });
  });
  test('cannot disable the last active admin', async () => {
    await expect(UserService.setActive(adminPublicId, false, 'someone-else'))
      .rejects.toMatchObject({ code: 'USER_LAST_ADMIN' });
  });
});
