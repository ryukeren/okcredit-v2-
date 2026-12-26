import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createAuditController } from '../controllers/audit.controller.js';
import { createAuthMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';

export function createAuditRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createAuditController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/', controller.list);

  return router;
}
