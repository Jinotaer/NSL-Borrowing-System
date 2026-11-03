import mongoose from 'mongoose';
import { UserRepository } from '../repositories/UserRepository';
import { verifyPassword, hashPassword } from '../auth/password';
import { signToken, tokenVersionOf } from '../auth/jwt';
import { AppError, ConflictError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { AuditService } from './AuditService';
import { newId } from '../utils/ids';
import { UserPosition } from '../types/domain';

function isDuplicateKeyError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: number }).code === 11000;
}

// An unknown identifier must cost the same as a real password check, or
// response time still reveals which accounts exist.
let dummyHash: Promise<string> | null = null;
async function burnPasswordTime(plain: string): Promise<void> {
  dummyHash ??= hashPassword('labtrack-timing-equalizer');
  await verifyPassword(await dummyHash, plain);
}

export const AuthService = {
  async needsSetup() {
    return (await UserRepository.count()) === 0;
  },

  // First-run bootstrap. This is the only way to mint an ADMIN on an empty
  // database, and it is deliberately gated on zero *users* rather than zero
  // admins: an existing STAFF account must never be able to escalate itself.
  // The sentinel document makes two concurrent first-run submissions race-safe
  // (the loser gets a duplicate-key error, not a second admin). On an existing
  // database with users but no admin, seed-admin remains the recovery path.
  async setup(input: { fullName: string; idNumber: string; email: string; password: string; position?: UserPosition }) {
    if (await UserRepository.count() > 0) {
      throw new AppError(ErrorCodes.SETUP_ALREADY_COMPLETED, 'Setup has already been completed', 409);
    }

    // Hash before opening the transaction: Argon2 takes long enough that
    // holding a transaction open for it would invite write conflicts.
    const passwordHash = await hashPassword(input.password);
    const session = await mongoose.startSession();
    let created: Awaited<ReturnType<typeof UserRepository.createInSession>> | null = null;
    try {
      created = await session.withTransaction(async () => {
        if (await UserRepository.countInSession(session) > 0) {
          throw new AppError(ErrorCodes.SETUP_ALREADY_COMPLETED, 'Setup has already been completed', 409);
        }
        await mongoose.connection
          .collection('setup_locks')
          .insertOne({ _id: 'initial-admin' as any }, { session });
        return UserRepository.createInSession({
          publicId: newId(),
          fullName: input.fullName.trim(),
          idNumber: input.idNumber.trim(),
          email: input.email.toLowerCase().trim(),
          passwordHash,
          role: 'ADMIN',
          position: input.position,
          active: true,
        } as any, session);
      });
    } catch (e) {
      if (isDuplicateKeyError(e)) {
        throw new AppError(ErrorCodes.SETUP_ALREADY_COMPLETED, 'Setup has already been completed', 409);
      }
      throw e;
    } finally {
      await session.endSession();
    }

    if (!created) {
      throw new AppError(ErrorCodes.DATABASE_ERROR, 'Could not create the administrator account', 500);
    }

    const token = signToken({
      userId: created.publicId, idNumber: created.idNumber, role: created.role,
      ver: tokenVersionOf(created),
    });
    await AuditService.record({
      actorId: created.publicId, action: 'AUTH_SETUP', entityType: 'user',
      entityId: created.publicId,
      newValues: { idNumber: created.idNumber, email: created.email, role: created.role },
    });
    return {
      token,
      user: {
        id: created.publicId, fullName: created.fullName, idNumber: created.idNumber,
        email: created.email, role: created.role, position: created.position,
      },
    };
  },

  async login(identifier: string, password: string, workstation?: string) {
    const normalized = identifier.trim().toLowerCase();
    // One identifier per shape: an email contains '@', an ID number does not.
    const user = normalized.includes('@')
      ? await UserRepository.findByEmail(normalized)
      : await UserRepository.findByIdNumber(normalized);
    if (!user) {
      await burnPasswordTime(password);
      await AuditService.record({
        actorId: 'anonymous', action: 'AUTH_LOGIN_FAILED', entityType: 'user',
        entityId: identifier, metadata: { reason: 'unknown_user' }, workstation,
      });
      throw new AppError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid email or password', 401);
    }
    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok) {
      await AuditService.record({
        actorId: user.publicId, action: 'AUTH_LOGIN_FAILED', entityType: 'user',
        entityId: user.publicId, workstation,
      });
      throw new AppError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid email or password', 401);
    }
    // Account state is only revealed after the password proves ownership.
    if (user.approvalPending) {
      await AuditService.record({
        actorId: user.publicId, action: 'AUTH_LOGIN_BLOCKED', entityType: 'user',
        entityId: user.publicId, metadata: { reason: 'pending_approval' }, workstation,
      });
      throw new AppError(
        ErrorCodes.AUTH_ACCOUNT_PENDING,
        'Your account is waiting for administrator approval.',
        403,
      );
    }
    if (!user.active) {
      await AuditService.record({
        actorId: user.publicId, action: 'AUTH_LOGIN_BLOCKED', entityType: 'user',
        entityId: user.publicId, workstation,
      });
      throw new AppError(ErrorCodes.AUTH_ACCOUNT_DISABLED, 'Account is disabled. Contact admin.', 403);
    }
    user.lastLoginAt = new Date();
    await user.save();

    const token = signToken({
      userId: user.publicId, idNumber: user.idNumber, role: user.role,
      ver: tokenVersionOf(user),
    });
    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_LOGIN', entityType: 'user',
      entityId: user.publicId, workstation,
    });
    return {
      token,
      user: { id: user.publicId, fullName: user.fullName, idNumber: user.idNumber, email: user.email, role: user.role, position: user.position },
    };
  },

  async register(input: { fullName: string; idNumber: string; email: string; password: string; position?: UserPosition }) {
    // Before the first-run setup, the only account that may exist is the
    // initial ADMIN. Otherwise an unauthenticated caller could race the setup
    // screen, create a STAFF account first, and permanently block bootstrap.
    if (await UserRepository.count() === 0) {
      throw new AppError(ErrorCodes.SETUP_REQUIRED, 'Complete the administrator setup first', 403);
    }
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
      position: input.position,
      active: false,
      approvalPending: true,
    } as any);

    await AuditService.record({
      actorId: user.publicId, action: 'AUTH_REGISTER', entityType: 'user',
      entityId: user.publicId, newValues: { idNumber: user.idNumber, email: user.email, role: user.role },
    });
    return {
      user: { id: user.publicId, fullName: user.fullName, idNumber: user.idNumber, email: user.email, role: user.role, position: user.position },
      pendingApproval: true,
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
    user.tokenVersion = tokenVersionOf(user) + 1;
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
      email: user.email, role: user.role, position: user.position,
    };
  },
};
