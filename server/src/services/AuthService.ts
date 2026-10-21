import { UserRepository } from '../repositories/UserRepository';
import { verifyPassword, hashPassword } from '../auth/password';
import { signToken } from '../auth/jwt';
import { AppError, ConflictError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { AuditService } from './AuditService';
import { EmailService } from './EmailService';
import { env } from '../config/env';
import { newId } from '../utils/ids';
import crypto from 'crypto';

const RESET_SUCCESS_MESSAGE = 'If an account exists for this email, a reset code has been sent.';

function generateResetCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function hashResetCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function codesMatch(storedHex: string, candidate: string): boolean {
  try {
    const a = Buffer.from(storedHex, 'hex');
    const b = Buffer.from(hashResetCode(candidate), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// Shared guard for the code-gated steps: loads the user with an outstanding,
// unexpired code or throws the matching error. Expiry and lockout clear the
// code so it can never be reused.
async function loadUserWithLiveCode(email: string) {
  const normalized = email.toLowerCase().trim();
  const user = await UserRepository.findByEmailWithReset(normalized);
  if (!user || !user.passwordResetCodeHash || !user.passwordResetExpires) {
    throw new AppError(ErrorCodes.AUTH_RESET_CODE_INVALID, 'Invalid reset code', 400);
  }
  if (!user.active) {
    throw new AppError(ErrorCodes.AUTH_ACCOUNT_DISABLED, 'Account is disabled. Contact admin.', 403);
  }
  const clearReset = async () => {
    user.passwordResetCodeHash = undefined;
    user.passwordResetExpires = undefined;
    user.passwordResetAttempts = 0;
    await user.save();
  };
  if (user.passwordResetExpires.getTime() < Date.now()) {
    await clearReset();
    throw new AppError(ErrorCodes.AUTH_RESET_CODE_EXPIRED, 'Reset code has expired. Request a new one.', 400);
  }
  if (user.passwordResetAttempts >= env.RESET_CODE_MAX_ATTEMPTS) {
    await clearReset();
    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_PASSWORD_RESET_LOCKED', entityType: 'user',
      entityId: user.publicId,
    });
    throw new AppError(ErrorCodes.AUTH_RESET_TOO_MANY_ATTEMPTS, 'Too many wrong attempts. Request a new code.', 429);
  }
  return user;
}

async function registerWrongCodeAttempt(user: Awaited<ReturnType<typeof loadUserWithLiveCode>>) {
  user.passwordResetAttempts += 1;
  await user.save();
  await AuditService.record({
    actorId: user.publicId, action: 'AUTH_PASSWORD_RESET_FAILED', entityType: 'user',
    entityId: user.publicId,
  });
}

export const AuthService = {
  async login(identifier: string, password: string, workstation?: string) {
    const normalized = identifier.trim().toLowerCase();
    // One identifier per shape: an email contains '@', an ID number does not.
    const user = normalized.includes('@')
      ? await UserRepository.findByEmail(normalized)
      : await UserRepository.findByIdNumber(normalized);
    if (!user) {
      await AuditService.record({
        actorId: 'anonymous', action: 'AUTH_LOGIN_FAILED', entityType: 'user',
        entityId: identifier, metadata: { reason: 'unknown_user' }, workstation,
      });
      throw new AppError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid email or password', 401);
    }
    if (!user.active) {
      await AuditService.record({
        actorId: user.publicId, action: 'AUTH_LOGIN_BLOCKED', entityType: 'user',
        entityId: user.publicId, workstation,
      });
      throw new AppError(ErrorCodes.AUTH_ACCOUNT_DISABLED, 'Account is disabled. Contact admin.', 403);
    }
    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok) {
      await AuditService.record({
        actorId: user.publicId, action: 'AUTH_LOGIN_FAILED', entityType: 'user',
        entityId: user.publicId, workstation,
      });
      throw new AppError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid email or password', 401);
    }
    user.lastLoginAt = new Date();
    await user.save();

    const token = signToken({ userId: user.publicId, idNumber: user.idNumber, role: user.role });
    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_LOGIN', entityType: 'user',
      entityId: user.publicId, workstation,
    });
    return {
      token,
      user: { id: user.publicId, fullName: user.fullName, idNumber: user.idNumber, email: user.email, role: user.role },
    };
  },

  async register(input: { fullName: string; idNumber: string; email: string; password: string }) {
    const idNumber = input.idNumber.trim();
    const email = input.email.toLowerCase().trim();
    if (await UserRepository.findByIdNumber(idNumber)) {
      throw new ConflictError(ErrorCodes.CONFLICT, 'ID number already exists');
    }
    if (await UserRepository.findByEmail(email)) {
      throw new ConflictError(ErrorCodes.CONFLICT, 'Email already exists');
    }
    const user = await UserRepository.create({
      publicId: newId(),
      fullName: input.fullName.trim(),
      idNumber,
      email,
      passwordHash: await hashPassword(input.password),
      role: 'STAFF', // Self-registration can never mint an admin.
      active: true,
    } as any);

    const token = signToken({ userId: user.publicId, idNumber: user.idNumber, role: user.role });
    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_REGISTER', entityType: 'user',
      entityId: user.publicId, newValues: { idNumber: user.idNumber, email: user.email, role: user.role },
    });
    return {
      token,
      user: { id: user.publicId, fullName: user.fullName, idNumber: user.idNumber, email: user.email, role: user.role },
    };
  },

  async logout(actorId: string) {
    await AuditService.record({
      actorId, action: 'AUTH_LOGOUT', entityType: 'user', entityId: actorId,
    });
  },

  // Changing a password requires the current one even for an authenticated
  // session, so a stolen token cannot silently take over the account.
  async changePassword(actorId: string, currentPassword: string, newPassword: string) {
    const user = await UserRepository.findByPublicIdWithPassword(actorId);
    if (!user) throw new AppError(ErrorCodes.AUTH_TOKEN_INVALID, 'User no longer exists', 401);
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      await AuditService.record({
        actorId, action: 'AUTH_PASSWORD_CHANGE_FAILED', entityType: 'user', entityId: actorId,
        metadata: { reason: 'invalid_current_password' },
      });
      throw new AppError(ErrorCodes.AUTH_CURRENT_PASSWORD_INVALID, 'Current password is incorrect', 400);
    }
    user.passwordHash = await hashPassword(newPassword);
    // An outstanding reset code must not be able to overwrite the new password.
    user.passwordResetCodeHash = undefined;
    user.passwordResetExpires = undefined;
    user.passwordResetAttempts = 0;
    await user.save();
    await AuditService.record({
      actorId, action: 'AUTH_PASSWORD_CHANGE', entityType: 'user', entityId: actorId,
    });
  },

  // Same shape login returns, so the client can refresh the persisted user
  // (name, email, role) instead of trusting a profile cached before a role
  // change. authenticate() has already verified the token and active flag.
  async me(actorId: string) {
    const user = await UserRepository.findByPublicId(actorId);
    if (!user) throw new AppError(ErrorCodes.AUTH_TOKEN_INVALID, 'User no longer exists', 401);
    return {
      id: user.publicId, fullName: user.fullName, idNumber: user.idNumber,
      email: user.email, role: user.role,
    };
  },

  // Step 1: issue a 6-digit code by email. Always returns the same message so
  // attackers cannot enumerate accounts (unknown / missing-email / disabled
  // accounts all look identical from the outside).
  async requestPasswordReset(email: string) {
    const normalized = email.toLowerCase().trim();
    const user = await UserRepository.findByEmail(normalized);
    if (!user || !user.email || !user.active) {
      await AuditService.record({
        actorId: user?.publicId ?? 'anonymous', action: 'AUTH_PASSWORD_RESET_NOOP', entityType: 'user',
        entityId: normalized, metadata: { reason: !user ? 'unknown_user' : 'inactive_or_no_email' },
      });
      return { message: RESET_SUCCESS_MESSAGE };
    }
    const code = generateResetCode();
    user.passwordResetCodeHash = hashResetCode(code);
    user.passwordResetExpires = new Date(Date.now() + env.RESET_CODE_TTL_MINUTES * 60_000);
    user.passwordResetAttempts = 0;
    await user.save();
    await EmailService.sendPasswordResetCode(user.email, code, user.fullName);
    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_PASSWORD_RESET_REQUESTED', entityType: 'user',
      entityId: user.publicId,
    });
    return { message: RESET_SUCCESS_MESSAGE };
  },

  // Step 2: confirm the code on its own screen. Wrong guesses count toward
  // the attempt limit; a correct code is NOT consumed here — resetPassword
  // re-verifies it when the new password is submitted.
  async verifyResetCode(email: string, code: string) {
    const user = await loadUserWithLiveCode(email);
    if (!codesMatch(user.passwordResetCodeHash!, code.trim())) {
      await registerWrongCodeAttempt(user);
      throw new AppError(ErrorCodes.AUTH_RESET_CODE_INVALID, 'Invalid reset code', 400);
    }
    return { valid: true };
  },

  // Step 3: verify the code again and set the new password. Single-use: the
  // code is cleared on success, expiry, or too many attempts.
  async resetPassword(email: string, code: string, newPassword: string) {
    const user = await loadUserWithLiveCode(email);
    if (!codesMatch(user.passwordResetCodeHash!, code.trim())) {
      await registerWrongCodeAttempt(user);
      throw new AppError(ErrorCodes.AUTH_RESET_CODE_INVALID, 'Invalid reset code', 400);
    }
    user.passwordHash = await hashPassword(newPassword);
    user.passwordResetCodeHash = undefined;
    user.passwordResetExpires = undefined;
    user.passwordResetAttempts = 0;
    await user.save();
    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_PASSWORD_RESET', entityType: 'user',
      entityId: user.publicId,
    });
    return { message: 'Password has been reset. You can now log in.' };
  },
};
