import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { BadRequestError } from '../utils/errors.js';

export function validateBody(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(
        new BadRequestError(
          parsed.error.issues[0]?.message ?? 'Invalid request payload.',
          'VALIDATION_ERROR',
          parsed.error.flatten().fieldErrors
        )
      );
    }
    req.body = parsed.data;
    return next();
  };
}
