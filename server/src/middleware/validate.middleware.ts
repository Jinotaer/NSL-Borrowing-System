import { Request, Response, NextFunction } from 'express';
import { ZodError, ZodType } from 'zod';
import { ValidationError } from '../errors/AppError';

// Validates body/query/params in one pass and writes the parsed result back, so
// schemas (not controller luck) decide which fields reach a service.
export const validate =
  (schema: ZodType) => async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = (await schema.parseAsync({
        body: req.body, query: req.query, params: req.params,
      })) as { body?: unknown; params?: unknown };
      // req.body and req.params are plain writable properties; req.query is a
      // prototype getter, so it stays raw and read-only for controllers.
      if (parsed.body !== undefined) req.body = parsed.body;
      if (parsed.params !== undefined) req.params = parsed.params as any;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        return next(
          new ValidationError(
            'Validation failed',
            err.issues.map((e) => ({ field: e.path.join('.'), message: e.message })),
          ),
        );
      }
      next(err);
    }
  };
