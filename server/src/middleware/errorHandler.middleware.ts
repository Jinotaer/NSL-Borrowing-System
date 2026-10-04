import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/AppError';
import { logger } from '../utils/logger';

// Central serializer. Never leak stack traces or raw Mongo errors to clients.
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  const status = err instanceof AppError ? err.statusCode : 500;
  const code = err instanceof AppError ? err.code : 'DATABASE_ERROR';

  if (!(err instanceof AppError)) {
    logger.error({ err, method: req.method, url: req.url }, 'Unhandled error');
  } else {
    logger.warn({ code: err.code, message: err.message, url: req.url }, 'Operational error');
  }

  const message =
    err instanceof AppError
      ? err.message
      : process.env.NODE_ENV === 'production'
        ? 'Internal server error'
        : String(err?.message || 'Internal server error');

  res.status(status).json({
    success: false,
    error: { code, message, ...(err?.details ? { details: err.details } : {}) },
  });
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
