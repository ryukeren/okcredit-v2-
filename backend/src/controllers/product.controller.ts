import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  createProduct,
  getProductDetails,
  listProducts,
  removeProduct,
  toggleProductStatus,
  updateProduct,
} from '../services/product.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

export function createProductController(prisma: PrismaClient) {
  return {
    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 12);
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
        const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
        const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
        const status =
          statusRaw === 'active' || statusRaw === 'inactive' ? statusRaw : 'all';
        const lowStockOnly = req.query.lowStockOnly === 'true';

        const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'name';
        const sortBy =
          sortByRaw === 'sku' ||
          sortByRaw === 'sellingPrice' ||
          sortByRaw === 'stockQty' ||
          sortByRaw === 'createdAt'
            ? sortByRaw
            : 'name';
        const sortDir = req.query.sortDir === 'desc' ? 'desc' : 'asc';

        const result = await runTenantControllerAction(prisma, req, () =>
          listProducts(prisma, req.tenantId!, {
            search: search || undefined,
            category: category || undefined,
            status,
            lowStockOnly,
            sortBy,
            sortDir,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          products: result.products,
          categories: result.categories,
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

    detail: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = parseUuidParam(req.params.id, 'product ID');
        const product = await runTenantControllerAction(prisma, req, () =>
          getProductDetails(prisma, productId, req.tenantId!)
        );
        sendSuccess(res, { product });
      } catch (err) {
        next(err);
      }
    },

    create: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const product = await runTenantControllerAction(prisma, req, async () => {
          const created = await createProduct(prisma, req.tenantId!, req.auth!.userId, req.body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PRODUCT_CREATED,
            entityType: 'PRODUCT',
            entityId: created.id,
            metadata: { sku: created.sku, name: created.name, sellingPrice: created.sellingPrice },
          });
          return created;
        });
        sendSuccess(res, { product }, 201);
      } catch (err) {
        next(err);
      }
    },

    update: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = parseUuidParam(req.params.id, 'product ID');
        const product = await runTenantControllerAction(prisma, req, async () => {
          const updated = await updateProduct(prisma, productId, req.tenantId!, req.body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PRODUCT_UPDATED,
            entityType: 'PRODUCT',
            entityId: updated.id,
            metadata: { sku: updated.sku, name: updated.name, sellingPrice: updated.sellingPrice },
          });
          return updated;
        });
        sendSuccess(res, { product });
      } catch (err) {
        next(err);
      }
    },

    updateStatus: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = parseUuidParam(req.params.id, 'product ID');
        const product = await runTenantControllerAction(prisma, req, async () => {
          const updated = await toggleProductStatus(
            prisma,
            productId,
            req.tenantId!,
            req.body.isActive
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PRODUCT_STATUS_CHANGED,
            entityType: 'PRODUCT',
            entityId: updated.id,
            metadata: { sku: updated.sku, isActive: updated.isActive },
          });
          return updated;
        });
        sendSuccess(res, { product });
      } catch (err) {
        next(err);
      }
    },

    remove: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = parseUuidParam(req.params.id, 'product ID');
        await runTenantControllerAction(prisma, req, async () => {
          await removeProduct(prisma, productId, req.tenantId!);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PRODUCT_DELETED,
            entityType: 'PRODUCT',
            entityId: productId,
          });
        });
        sendSuccess(res, { message: 'Product deleted permanently.' });
      } catch (err) {
        next(err);
      }
    },
  };
}
