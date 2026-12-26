import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createInventoryController } from '../controllers/inventory.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  stockMovementActionSchema,
  updateMinStockSchema,
} from '../validators/inventory.validators.js';

export function createInventoryRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createInventoryController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/alerts/low-stock', controller.lowStockAlerts);
  router.get('/movements', controller.listMovements);
  router.post(
    '/movements',
    requireCsrf,
    validateBody(stockMovementActionSchema),
    controller.recordMovement
  );
  router.patch(
    '/thresholds/:productId',
    requireCsrf,
    validateBody(updateMinStockSchema),
    controller.updateThreshold
  );

  return router;
}
