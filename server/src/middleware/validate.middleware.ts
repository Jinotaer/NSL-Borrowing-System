import { Request, Response, NextFunction } from 'express';
import { ZodError, ZodType } from 'zod';
import { ValidationError } from '../errors/AppError';

// Validates body/query/params in one pass; strips unknown keys via schema .strict().
export const validate =
  (schema: ZodType) => async (req: Request, _res: Response, next: NextFunction) => {
    try {
      await schema.parseAsync({ body: req.body, query: req.query, params: req.params });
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
