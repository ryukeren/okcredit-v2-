import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createStaffController } from '../controllers/staff.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { updateStaffStatusSchema } from '../validators/invitation.validators.js';

export function createStaffRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createStaffController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.get('/', requireAuth, requireTenantContext, requireRole('OWNER'), controller.list);
  router.patch(
    '/:id/status',
    requireAuth,
    requireTenantContext,
    requireRole('OWNER'),
    requireCsrf,
    validateBody(updateStaffStatusSchema),
    controller.updateStatus
  );

  return router;
}
