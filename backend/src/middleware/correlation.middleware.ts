import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const SAFE_CORRELATION_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Attaches a sanitized request correlation ID for audit logging and safe error tracing.
 */
export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const inbound = req.header('x-request-id')?.trim();
  const correlationId =
    inbound && SAFE_CORRELATION_ID_REGEX.test(inbound) ? inbound : crypto.randomUUID();

  req.correlationId = correlationId;
  res.setHeader('X-Request-Id', correlationId);
  next();
}
