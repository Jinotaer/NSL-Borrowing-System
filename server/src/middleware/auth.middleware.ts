import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../auth/jwt';
import { AppError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { UserModel } from '../models/User';

// JWT Bearer auth. Also rejects deactivated accounts on every request.
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(ErrorCodes.AUTH_TOKEN_MISSING, 'Authentication token required', 401);
    }
    const payload = verifyToken(header.slice(7));
    const user = await UserModel.findOne({ publicId: payload.userId }).select('+passwordHash active');
    if (!user) throw new AppError(ErrorCodes.AUTH_TOKEN_INVALID, 'User no longer exists', 401);
    if (!user.active) throw new AppError(ErrorCodes.AUTH_ACCOUNT_DISABLED, 'Account is disabled', 403);
    req.user = { userId: payload.userId, role: payload.role, idNumber: payload.idNumber ?? '' };
    next();
  } catch (err: any) {
    if (err instanceof AppError) return next(err);
    return next(new AppError(ErrorCodes.AUTH_TOKEN_INVALID, 'Invalid or expired token', 401));
  }
}
