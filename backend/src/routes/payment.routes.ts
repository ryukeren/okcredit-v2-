import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createPaymentController } from '../controllers/payment.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  allocatePaymentSchema,
  recordPaymentSchema,
} from '../validators/payment.validators.js';

export function createPaymentRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createPaymentController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/', requireCsrf, validateBody(recordPaymentSchema), controller.create);
  router.post('/:id/allocate', requireCsrf, validateBody(allocatePaymentSchema), controller.allocate);

  return router;
}
