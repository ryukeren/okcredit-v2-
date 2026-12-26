import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createInvitationController } from '../controllers/invitation.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { createAuthRateLimiter } from '../middleware/rateLimit.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  acceptInvitationSchema,
  createInvitationSchema,
} from '../validators/invitation.validators.js';

export function createInvitationRoutes(
  prisma: PrismaClient,
  options: { disableRateLimit?: boolean } = {}
): Router {
  const router = Router();
  const controller = createInvitationController(prisma);
  const requireAuth = createAuthMiddleware(prisma);
  const inviteLimiter = options.disableRateLimit
    ? (_req: unknown, _res: unknown, next: () => void) => next()
    : createAuthRateLimiter(30, 15 * 60 * 1000);

  // Public invitation token verification & acceptance endpoints (rate-limited against token guessing)
  router.get('/verify/:token', inviteLimiter as never, controller.preview);
  router.post('/accept', inviteLimiter as never, validateBody(acceptInvitationSchema), controller.accept);

  // Protected Owner-only workspace invitation management
  router.get('/', requireAuth, requireTenantContext, requireRole('OWNER'), controller.list);
  router.post(
    '/',
    requireAuth,
    requireTenantContext,
    requireRole('OWNER'),
    requireCsrf,
    validateBody(createInvitationSchema),
    controller.create
  );
  router.post(
    '/:id/revoke',
    requireAuth,
    requireTenantContext,
    requireRole('OWNER'),
    requireCsrf,
    controller.revoke
  );

  return router;
}
