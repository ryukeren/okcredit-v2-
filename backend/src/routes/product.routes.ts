import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createProductController } from '../controllers/product.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  createProductSchema,
  updateProductSchema,
  updateProductStatusSchema,
} from '../validators/product.validators.js';

export function createProductRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createProductController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/', requireCsrf, validateBody(createProductSchema), controller.create);
  router.patch('/:id', requireCsrf, validateBody(updateProductSchema), controller.update);
  router.patch(
    '/:id/status',
    requireCsrf,
    validateBody(updateProductStatusSchema),
    controller.updateStatus
  );
  router.delete('/:id', requireCsrf, controller.remove);

  return router;
}
