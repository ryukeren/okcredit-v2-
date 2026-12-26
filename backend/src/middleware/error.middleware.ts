import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { sendError } from '../utils/response.js';

export function notFoundHandler(req: Request, res: Response) {
  sendError(res, 404, 'ROUTE_NOT_FOUND', `Endpoint ${req.method} ${req.originalUrl} not found.`);
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }

  if (err instanceof ZodError) {
    return sendError(
      res,
      400,
      'VALIDATION_ERROR',
      err.issues[0]?.message ?? 'Invalid input.',
      err.flatten().fieldErrors
    );
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return sendError(res, 409, 'CONFLICT', 'A record with those unique details already exists.');
    }
    if (err.code === 'P2025') {
      return sendError(res, 404, 'NOT_FOUND', 'Requested record was not found.');
    }
  }

  // Never log raw secrets/credentials/tokens; log only correlation ID and safe error name/summary outside test noise
  if (process.env.NODE_ENV !== 'test') {
    const safeName = err instanceof Error ? err.name : 'UnknownError';
    console.error(`[okcredit-v2-backend] [${req.correlationId ?? 'no-cid'}] Unhandled ${safeName}`);
  }

  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.');
}
