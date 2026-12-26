import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createAnalyticsController } from '../controllers/analytics.controller.js';
import { createAuthMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';

export function createAnalyticsRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createAnalyticsController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/overview', controller.overview);

  return router;
}
