import type { NextFunction, Request, Response } from 'express';
import { PaymentMethod, type PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  allocateExistingPayment,
  getPaymentDetails,
  listPayments,
  recordPayment,
} from '../services/payment.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parseDateRangeQuery } from '../utils/dates.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

const PAYMENT_METHODS = new Set<string>(Object.values(PaymentMethod));

export function createPaymentController(prisma: PrismaClient) {
  return {
    create: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const headerIdempotency = req.header('x-idempotency-key')?.trim();
        const body = {
          ...req.body,
          ...(headerIdempotency && !req.body.idempotencyKey
            ? { idempotencyKey: headerIdempotency }
            : {}),
        };
        const payment = await runTenantControllerAction(prisma, req, async () => {
          const created = await recordPayment(prisma, req.tenantId!, req.auth!.userId, body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PAYMENT_RECORDED,
            entityType: 'PAYMENT',
            entityId: created.id,
            metadata: {
              paymentNumber: created.paymentNumber,
              customerId: created.customerId,
              amount: created.amount,
              paymentMethod: created.paymentMethod,
            },
          });
          return created;
        });
        sendSuccess(res, { payment }, 201);
      } catch (err) {
        next(err);
      }
    },

    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const customerId =
          typeof req.query.customerId === 'string' && req.query.customerId.trim()
            ? parseUuidParam(req.query.customerId, 'customer ID')
            : undefined;
        const methodRaw =
          typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod : undefined;
        const paymentMethod =
          methodRaw && PAYMENT_METHODS.has(methodRaw) ? (methodRaw as PaymentMethod) : undefined;
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
        const { dateFrom, dateTo } = parseDateRangeQuery(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          listPayments(prisma, req.tenantId!, {
            customerId,
            paymentMethod,
            search: search || undefined,
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          payments: result.payments,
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
        const paymentId = parseUuidParam(req.params.id, 'payment ID');
        const payment = await runTenantControllerAction(prisma, req, () =>
          getPaymentDetails(prisma, paymentId, req.tenantId!)
        );
        sendSuccess(res, { payment });
      } catch (err) {
        next(err);
      }
    },

    allocate: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const paymentId = parseUuidParam(req.params.id, 'payment ID');
        const payment = await runTenantControllerAction(prisma, req, async () => {
          const updated = await allocateExistingPayment(
            prisma,
            req.tenantId!,
            req.auth!.userId,
            paymentId,
            req.body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.PAYMENT_ALLOCATED,
            entityType: 'PAYMENT',
            entityId: updated.id,
            metadata: {
              paymentNumber: updated.paymentNumber,
              allocatedTotal: updated.allocatedAmount,
              unallocatedAmount: updated.unallocatedAmount,
            },
          });
          return updated;
        });
        sendSuccess(res, { payment });
      } catch (err) {
        next(err);
      }
    },
  };
}
