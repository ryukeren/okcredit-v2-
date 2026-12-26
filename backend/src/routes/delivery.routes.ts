import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createDeliveryController } from '../controllers/delivery.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  assignDeliverySchema,
  rescheduleDeliverySchema,
  updateDeliveryStatusSchema,
} from '../validators/delivery.validators.js';

export function createDeliveryRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createDeliveryController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext);

  // Staff + Owner endpoints (strictly scoped to assignedStaffId when role === STAFF)
  router.get('/my', requireRole('OWNER', 'STAFF'), controller.listMine);

  // Owner-only workspace delivery overview & assignment/rescheduling
  router.get('/', requireRole('OWNER'), controller.listAll);
  router.get('/:id', requireRole('OWNER', 'STAFF'), controller.detail);

  router.post(
    '/:id/assign',
    requireRole('OWNER'),
    requireCsrf,
    validateBody(assignDeliverySchema),
    controller.assign
  );

  router.post(
    '/:id/reschedule',
    requireRole('OWNER'),
    requireCsrf,
    validateBody(rescheduleDeliverySchema),
    controller.reschedule
  );

  router.patch(
    '/:id/status',
    requireRole('OWNER', 'STAFF'),
    requireCsrf,
    validateBody(updateDeliveryStatusSchema),
    controller.updateStatus
  );

  return router;
}
