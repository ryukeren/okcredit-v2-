import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createCustomerController } from '../controllers/customer.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  createCustomerSchema,
  updateCustomerSchema,
  updateCustomerStatusSchema,
} from '../validators/customer.validators.js';

export function createCustomerRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createCustomerController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/', requireCsrf, validateBody(createCustomerSchema), controller.create);
  router.patch('/:id', requireCsrf, validateBody(updateCustomerSchema), controller.update);
  router.patch(
    '/:id/status',
    requireCsrf,
    validateBody(updateCustomerStatusSchema),
    controller.updateStatus
  );
  router.delete('/:id', requireCsrf, controller.remove);

  return router;
}
