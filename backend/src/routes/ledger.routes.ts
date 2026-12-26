import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createLedgerController } from '../controllers/ledger.controller.js';
import { createAuthMiddleware, requireCsrf } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/rbac.middleware.js';
import { requireTenantContext } from '../middleware/tenant.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { ledgerAdjustmentSchema } from '../validators/ledger.validators.js';

export function createLedgerRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const controller = createLedgerController(prisma);
  const requireAuth = createAuthMiddleware(prisma);

  router.use(requireAuth, requireTenantContext, requireRole('OWNER'));

  router.get('/', controller.list);
  router.get('/reconciliation', controller.reconcile);
  router.get('/customers/:customerId/statement', controller.statement);
  router.post(
    '/customers/:customerId/adjustments',
    requireCsrf,
    validateBody(ledgerAdjustmentSchema),
    controller.createAdjustment
  );

  return router;
}
