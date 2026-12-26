import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createOrderController } from '../controllers/order.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { cancelOrderSchema, createOrderSchema } from '../validators/order.validators.js';

export function createOrderRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createOrderController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/', requireCsrf, validateBody(createOrderSchema), controller.create);
  router.post('/:id/cancel', requireCsrf, validateBody(cancelOrderSchema), controller.cancel);

  return router;
}
