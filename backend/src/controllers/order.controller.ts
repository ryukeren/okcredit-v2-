import type { NextFunction, Request, Response } from 'express';
import { OrderStatus, type PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  cancelOrder,
  createOrder,
  getOrderDetails,
  listOrders,
} from '../services/order.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parseDateRangeQuery } from '../utils/dates.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

const ORDER_STATUSES = new Set<string>(Object.values(OrderStatus));

export function createOrderController(prisma: PrismaClient) {
  return {
    create: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const order = await runTenantControllerAction(prisma, req, async () => {
          const created = await createOrder(prisma, req.tenantId!, req.auth!.userId, req.body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.ORDER_CREATED,
            entityType: 'ORDER',
            entityId: created.id,
            metadata: {
              orderNumber: created.orderNumber,
              customerId: created.customerId,
              totalAmount: created.totalAmount,
            },
          });
          return created;
        });
        sendSuccess(res, { order }, 201);
      } catch (err) {
        next(err);
      }
    },

    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 12);
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
        const customerId =
          typeof req.query.customerId === 'string' && req.query.customerId.trim()
            ? parseUuidParam(req.query.customerId, 'customer ID')
            : undefined;
        const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined;
        const status = statusRaw && ORDER_STATUSES.has(statusRaw) ? (statusRaw as OrderStatus) : undefined;
        const { dateFrom, dateTo } = parseDateRangeQuery(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          listOrders(prisma, req.tenantId!, {
            search: search || undefined,
            customerId,
            status,
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          orders: result.orders,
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
        const orderId = parseUuidParam(req.params.id, 'order ID');
        const order = await runTenantControllerAction(prisma, req, () =>
          getOrderDetails(prisma, orderId, req.tenantId!)
        );
        sendSuccess(res, { order });
      } catch (err) {
        next(err);
      }
    },

    cancel: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orderId = parseUuidParam(req.params.id, 'order ID');
        const order = await runTenantControllerAction(prisma, req, async () => {
          const cancelled = await cancelOrder(
            prisma,
            orderId,
            req.tenantId!,
            req.auth!.userId,
            req.body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.ORDER_CANCELLED,
            entityType: 'ORDER',
            entityId: cancelled.id,
            metadata: {
              orderNumber: cancelled.orderNumber,
              resolution: cancelled.cancellationResolution,
              reason: cancelled.cancellationReason,
            },
          });
          return cancelled;
        });
        sendSuccess(res, { order });
      } catch (err) {
        next(err);
      }
    },
  };
}
