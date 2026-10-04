import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../errors/AppError';
import { Role } from '../types/domain';

// Role gate: requireRole('ADMIN') / requireRole('ADMIN','STAFF')
export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new ForbiddenError('Not authenticated'));
    if (!allowed.includes(req.user.role)) {
      return next(new ForbiddenError(`Requires role: ${allowed.join(' or ')}`));
    }
    next();
  };
}
