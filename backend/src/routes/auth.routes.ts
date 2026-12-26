import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createAuthController } from '../controllers/auth.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { createAuthRateLimiter } from '../middleware/rateLimit.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { loginSchema, registerOwnerSchema } from '../validators/auth.validators.js';

export function createAuthRoutes(
  prisma: PrismaClient,
  options: { disableRateLimit?: boolean } = {}
): Router {
  const router = Router();
  const controller = createAuthController(prisma);
  const requireAuth = createAuthMiddleware(prisma);
  const authLimiter = options.disableRateLimit
    ? (_req: unknown, _res: unknown, next: () => void) => next()
    : createAuthRateLimiter(20, 15 * 60 * 1000);

  router.post(
    '/register-owner',
    authLimiter as never,
    validateBody(registerOwnerSchema),
    controller.registerOwner
  );

  router.post(
    '/login',
    authLimiter as never,
    validateBody(loginSchema),
    controller.login
  );

  router.post('/logout', requireAuth, requireTenantContext, requireCsrf, controller.logout);
  router.get('/me', requireAuth, requireTenantContext, controller.me);

  return router;
}
