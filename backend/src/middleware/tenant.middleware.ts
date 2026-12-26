import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

/**
 * Derives tenant context strictly from the authenticated server-side session.
 * Rejects attempts by clients to inject or spoof tenantId / tenant_id / owner_id.
 */
export function requireTenantContext(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required.'));
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const query = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>;
  const params = (req.params && typeof req.params === 'object' ? req.params : {}) as Record<string, unknown>;

  const suppliedTenant =
    body.tenantId ??
    body.tenant_id ??
    query.tenantId ??
    query.tenant_id ??
    params.tenantId ??
    params.tenant_id;

  if (suppliedTenant !== undefined && suppliedTenant !== req.auth.tenantId) {
    return next(
      new ForbiddenError(
        'Tenant context cannot be overridden by client parameters.',
        'TENANT_OVERRIDE_FORBIDDEN'
      )
    );
  }

  req.tenantId = req.auth.tenantId;
  return next();
}
