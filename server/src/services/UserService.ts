import { UserRepository } from '../repositories/UserRepository';
import { hashPassword } from '../auth/password';
import { AppError, ConflictError, NotFoundError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId } from '../utils/ids';
import { Role, UserPosition } from '../types/domain';
import { normalizeIdNumber } from '../models/User';

export const UserService = {
  async createStaff(input: { fullName: string; idNumber: string; email: string; password: string; role: Role; position?: UserPosition }, actorId: string) {
    const existing = await UserRepository.findByIdNumber(input.idNumber);
    if (existing) throw new ConflictError(ErrorCodes.CONFLICT, 'ID number already exists');
    const emailTaken = await UserRepository.findByEmail(input.email);
    if (emailTaken) throw new ConflictError(ErrorCodes.CONFLICT, 'Email already exists');
    const passwordHash = await hashPassword(input.password);
    const user = await UserRepository.create({
      publicId: newId(),
      fullName: input.fullName,
      idNumber: input.idNumber,
      email: input.email.toLowerCase().trim(),
      passwordHash,
      role: input.role,
      position: input.position,
      active: true,
    } as any);
    const { AuditService } = await import('./AuditService');
    await AuditService.record({ actorId, action: 'USER_CREATE', entityType: 'user', entityId: user.publicId, newValues: { idNumber: user.idNumber, email: user.email, role: user.role } });
    return sanitize(user);
  },
  async list(page = 1, limit = 20) {
    const [items, total] = await Promise.all([UserRepository.list(page, limit), UserRepository.count()]);
    return { items: items.map(sanitize), total };
  },
  async updateStaff(publicId: string, patch: { fullName?: string; email?: string; role?: Role; idNumber?: string; position?: UserPosition }, actorId: string) {
    const target = await UserRepository.findByPublicId(publicId);
    if (!target) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    const update: Partial<{ fullName: string; email: string; role: Role; idNumber: string; position: UserPosition }> = {};
    if (patch.position !== undefined) {
      update.position = patch.position;
    }
    if (patch.fullName !== undefined) {
      const fullName = patch.fullName.trim();
      if (fullName.length < 2) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Full name is required', 400);
      }
      update.fullName = fullName;
    }
    if (patch.idNumber !== undefined) {
      const idNumber = normalizeIdNumber(patch.idNumber);
      const taken = await UserRepository.findByIdNumber(idNumber);
      if (taken && taken.publicId !== publicId) throw new ConflictError(ErrorCodes.CONFLICT, 'ID number already exists');
      update.idNumber = idNumber;
    }
    if (patch.email !== undefined) {
      const email = patch.email.toLowerCase().trim();
      const taken = await UserRepository.findByEmail(email);
      if (taken && taken.publicId !== publicId) throw new ConflictError(ErrorCodes.CONFLICT, 'Email already exists');
      update.email = email;
    }
    if (patch.role !== undefined && patch.role !== target.role) {
      if (publicId === actorId) {
        throw new AppError(ErrorCodes.USER_CANNOT_CHANGE_OWN_ROLE, 'You cannot change your own role', 403);
      }
      if (target.role === 'ADMIN') {
        const otherAdmins = await UserRepository.countActiveAdmins(publicId);
        if (otherAdmins === 0) {
          throw new AppError(ErrorCodes.USER_LAST_ADMIN, 'Cannot demote the last active admin', 403);
        }
      }
      update.role = patch.role;
    }
    const user = await UserRepository.updateByPublicId(publicId, update as any);
    if (!user) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    // Two concurrent demotions can each observe one surviving admin. Re-count
    // after the write and roll back rather than leave the system with no admin.
    if (update.role && update.role !== 'ADMIN' && target.role === 'ADMIN' && target.active) {
      if ((await UserRepository.countActiveAdmins()) === 0) {
        await UserRepository.updateByPublicId(publicId, { role: 'ADMIN' } as any);
        throw new AppError(ErrorCodes.USER_LAST_ADMIN, 'Cannot demote the last active admin', 403);
      }
    }
    const { AuditService } = await import('./AuditService');
    await AuditService.record({ actorId, action: 'USER_UPDATE', entityType: 'user', entityId: publicId, newValues: update });
    return sanitize(user);
  },
  // Offline labs have no email channel, so password recovery is an ADMIN task.
  // The caller has already passed requireRole('ADMIN'); self-service stays on
  // /auth/change-password, which requires the current password.
  async resetPassword(publicId: string, newPassword: string, actorId: string) {
    if (publicId === actorId) {
      throw new AppError(
        ErrorCodes.USER_CANNOT_RESET_OWN_PASSWORD,
        'Use Change password for your own account',
        403,
      );
    }
    const target = await UserRepository.findByPublicId(publicId);
    if (!target) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    const passwordHash = await hashPassword(newPassword);
    const user = await UserRepository.resetPassword(publicId, passwordHash);
    if (!user) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    const { AuditService } = await import('./AuditService');
    await AuditService.record({
      actorId,
      action: 'USER_PASSWORD_RESET',
      entityType: 'user',
      entityId: publicId,
      newValues: { idNumber: target.idNumber },
    });
    return { id: publicId };
  },
  async setActive(publicId: string, active: boolean, actorId: string) {
    if (!active && publicId === actorId) {
      throw new AppError(ErrorCodes.USER_CANNOT_DISABLE_SELF, 'You cannot disable your own account', 403);
    }
    const target = await UserRepository.findByPublicId(publicId);
    if (!target) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    if (!active && target.role === 'ADMIN' && target.active) {
      if ((await UserRepository.countActiveAdmins(publicId)) === 0) {
        throw new AppError(ErrorCodes.USER_LAST_ADMIN, 'Cannot disable the last active admin', 403);
      }
    }
    const user = await UserRepository.updateByPublicId(publicId, { active } as any);
    if (!user) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    if (!active && target.role === 'ADMIN' && target.active) {
      if ((await UserRepository.countActiveAdmins()) === 0) {
        await UserRepository.updateByPublicId(publicId, { active: true } as any);
        throw new AppError(ErrorCodes.USER_LAST_ADMIN, 'Cannot disable the last active admin', 403);
      }
    }
    const { AuditService } = await import('./AuditService');
    await AuditService.record({ actorId, action: active ? 'USER_ENABLE' : 'USER_DISABLE', entityType: 'user', entityId: publicId });
    return sanitize(user);
  },
  async approve(publicId: string, actorId: string) {
    const target = await UserRepository.findByPublicId(publicId);
    if (!target) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    if (target.role !== 'STAFF') {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Only staff accounts can be approved', 400);
    }
    if (!target.approvalPending) {
      throw new AppError(ErrorCodes.CONFLICT, 'This account is not awaiting approval', 409);
    }
    const user = await UserRepository.updateByPublicId(publicId, {
      active: true,
      approvalPending: false,
    } as any);
    if (!user) throw new NotFoundError(ErrorCodes.NOT_FOUND, 'User not found');
    const { AuditService } = await import('./AuditService');
    await AuditService.record({
      actorId,
      action: 'USER_APPROVE',
      entityType: 'user',
      entityId: publicId,
      newValues: { active: true, approvalPending: false, role: user.role },
    });
    return sanitize(user);
  },
};

function sanitize(u: any) {
  return { id: u.publicId, fullName: u.fullName, idNumber: u.idNumber, email: u.email, role: u.role, position: u.position, active: u.active, approvalPending: Boolean(u.approvalPending), lastLoginAt: u.lastLoginAt, createdAt: u.createdAt };
}
