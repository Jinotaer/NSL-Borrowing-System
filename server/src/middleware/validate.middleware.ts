import { Request, Response, NextFunction } from 'express';
import { AnyZodObject, ZodError } from 'zod';
import { ValidationError } from '../errors/AppError';

// Validates body/query/params in one pass; strips unknown keys via schema .strict().
export const validate =
  (schema: AnyZodObject) => async (req: Request, _res: Response, next: NextFunction) => {
    try {
      await schema.parseAsync({ body: req.body, query: req.query, params: req.params });
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        return next(
          new ValidationError(
            'Validation failed',
            err.errors.map((e) => ({ field: e.path.join('.'), message: e.message })),
          ),
        );
      }
      next(err);
    }
  };
