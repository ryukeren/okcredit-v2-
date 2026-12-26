import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { runWithTenantTransaction } from '../config/tenantContext.js';
import { findActiveSessionByTokenHash, touchSession } from '../repositories/session.repository.js';
import { sha256Hex, timingSafeEqualHex } from '../utils/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function createAuthMiddleware(prisma: PrismaClient) {
  return async function requireAuth(req: Request, _res: Response, next: NextFunction) {
    try {
      const rawToken = req.cookies?.[env.SESSION_COOKIE_NAME];
      if (!rawToken || typeof rawToken !== 'string') {
        return next(new UnauthorizedError('Authentication required.', 'NO_SESSION'));
      }

      const tokenHash = sha256Hex(rawToken);
      const session = await findActiveSessionByTokenHash(prisma, tokenHash);

      if (!session) {
        return next(new UnauthorizedError('Session is invalid or expired.', 'INVALID_SESSION'));
      }

      if (!session.user.isActive) {
        return next(new ForbiddenError('Account has been deactivated.', 'ACCOUNT_INACTIVE'));
      }

      if (!session.tenant.isActive) {
        return next(new ForbiddenError('Workspace is inactive.', 'TENANT_INACTIVE'));
      }

      // Enforce invariant: session tenantId and user tenantId must match
      if (session.tenantId !== session.user.tenantId) {
        return next(new ForbiddenError('Tenant context mismatch.', 'TENANT_MISMATCH'));
      }

      req.auth = {
        userId: session.user.id,
        tenantId: session.tenantId,
        role: session.user.role,
        sessionId: session.id,
        csrfToken: session.csrfToken,
        user: {
          id: session.user.id,
          username: session.user.username,
          email: session.user.email,
          fullName: session.user.fullName,
          phone: session.user.phone,
          role: session.user.role,
          staffTitle: session.user.staffTitle,
          isActive: session.user.isActive,
          lastLoginAt: session.user.lastLoginAt,
          createdAt: session.user.createdAt,
        },
        tenant: session.tenant,
      };

      // Update lastSeenAt inside a tenant-scoped RLS transaction only when >60s stale
      if (Date.now() - session.lastSeenAt.getTime() > 60_000) {
        void runWithTenantTransaction(prisma, session.tenantId, (tx) =>
          touchSession(tx, session.id, session.tenantId)
        ).catch(() => undefined);
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireCsrf(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required.'));
  }
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  const headerToken = req.header('x-csrf-token');
  if (!headerToken || !timingSafeEqualHex(headerToken, req.auth.csrfToken)) {
    return next(new ForbiddenError('Missing or invalid CSRF token.', 'INVALID_CSRF_TOKEN'));
  }

  return next();
}
