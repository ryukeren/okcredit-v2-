import type { NextFunction, Request, Response } from 'express';
import { StockMovementType, type PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  adjustInventoryStock,
  listInventoryMovements,
  listLowStockAlerts,
  setProductMinThreshold,
} from '../services/inventory.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

const MOVEMENT_TYPES = new Set<string>(Object.values(StockMovementType));

export function createInventoryController(prisma: PrismaClient) {
  return {
    recordMovement: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await runTenantControllerAction(prisma, req, async () => {
          const outcome = await adjustInventoryStock(
            prisma,
            req.tenantId!,
            req.auth!.userId,
            req.body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.STOCK_MOVEMENT_RECORDED,
            entityType: 'STOCK_MOVEMENT',
            entityId: outcome.movement.id,
            metadata: {
              productId: outcome.product.id,
              sku: outcome.product.sku,
              movementType: outcome.movement.movementType,
              quantity: outcome.movement.quantity,
              balanceAfter: outcome.movement.balanceAfter,
            },
          });
          return outcome;
        });
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },

    listMovements: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const productId =
          typeof req.query.productId === 'string' && req.query.productId.trim()
            ? parseUuidParam(req.query.productId, 'product ID')
            : undefined;
        const typeRaw = typeof req.query.movementType === 'string' ? req.query.movementType : undefined;
        const movementType =
          typeRaw && MOVEMENT_TYPES.has(typeRaw) ? (typeRaw as StockMovementType) : undefined;

        const result = await runTenantControllerAction(prisma, req, () =>
          listInventoryMovements(prisma, req.tenantId!, {
            productId,
            movementType,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          movements: result.movements,
          pagination: {
            page,
            limit,
            total: result.total,
            totalPages: Math.max(1, Math.ceil(result.total / limit)),
          },
        });
      } catch (err) {
        next(err);
      }
    },

    lowStockAlerts: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const alerts = await runTenantControllerAction(prisma, req, () =>
          listLowStockAlerts(prisma, req.tenantId!)
        );
        sendSuccess(res, { alerts });
      } catch (err) {
        next(err);
      }
    },

    updateThreshold: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = parseUuidParam(req.params.productId, 'product ID');
        const product = await runTenantControllerAction(prisma, req, async () => {
          const updated = await setProductMinThreshold(
            prisma,
            productId,
            req.tenantId!,
            req.body.minStockLevel
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PRODUCT_THRESHOLD_UPDATED,
            entityType: 'PRODUCT',
            entityId: updated.id,
            metadata: { sku: updated.sku, minStockLevel: updated.minStockLevel },
          });
          return updated;
        });
        sendSuccess(res, { product });
      } catch (err) {
        next(err);
      }
    },
  };
}
