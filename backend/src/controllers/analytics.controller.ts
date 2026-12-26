import type { NextFunction, Request, Response } from 'express';
import { PaymentMethod, type PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import type { TrendGranularity } from '../repositories/analytics.repository.js';
import {
  fetchAnalyticsOverview,
  fetchCollectionsReport,
  fetchOutstandingReport,
  fetchProductSalesReport,
  fetchReconciliationReport,
  fetchSalesReport,
  fetchTopCustomersReport,
} from '../services/analytics.service.js';
import { parseDateRangeQuery } from '../utils/dates.js';
import { parsePagination } from '../utils/pagination.js';
import { sendSuccess } from '../utils/response.js';

const GRANULARITIES = new Set<TrendGranularity>(['daily', 'weekly', 'monthly']);
const PAYMENT_METHODS = new Set<string>(Object.values(PaymentMethod));

function parseDateFilters(req: Request): {
  dateFrom?: Date;
  dateTo?: Date;
  granularity: TrendGranularity;
} {
  const { dateFrom, dateTo } = parseDateRangeQuery(req);
  const granRaw = typeof req.query.granularity === 'string' ? req.query.granularity : 'daily';
  const granularity: TrendGranularity = GRANULARITIES.has(granRaw as TrendGranularity)
    ? (granRaw as TrendGranularity)
    : 'daily';

  return { dateFrom, dateTo, granularity };
}

export function createAnalyticsController(prisma: PrismaClient) {
  return {
    overview: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const filters = parseDateFilters(req);
        const analytics = await runTenantControllerAction(prisma, req, () =>
          fetchAnalyticsOverview(prisma, req.tenantId!, filters)
        );
        sendSuccess(res, { analytics });
      } catch (err) {
        next(err);
      }
    },

    salesReport: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const filters = parseDateFilters(req);
        const report = await runTenantControllerAction(prisma, req, () =>
          fetchSalesReport(prisma, req.tenantId!, filters)
        );
        sendSuccess(res, { report });
      } catch (err) {
        next(err);
      }
    },

    collectionsReport: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const { dateFrom, dateTo } = parseDateFilters(req);
        const methodRaw =
          typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod : undefined;
        const paymentMethod =
          methodRaw && PAYMENT_METHODS.has(methodRaw) ? (methodRaw as PaymentMethod) : undefined;

        const result = await runTenantControllerAction(prisma, req, () =>
          fetchCollectionsReport(prisma, req.tenantId!, {
            dateFrom,
            dateTo,
            paymentMethod,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          summary: result.summary,
          methodBreakdown: result.methodBreakdown,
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

    outstandingReport: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
        const onlyWithBalance = req.query.onlyWithBalance === 'true';

        const result = await runTenantControllerAction(prisma, req, () =>
          fetchOutstandingReport(prisma, req.tenantId!, {
            search: search || undefined,
            onlyWithBalance,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          summary: result.summary,
          customers: result.customers,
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

    productSalesReport: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const { dateFrom, dateTo } = parseDateFilters(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          fetchProductSalesReport(prisma, req.tenantId!, {
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          products: result.products,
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

    topCustomersReport: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const { dateFrom, dateTo } = parseDateFilters(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          fetchTopCustomersReport(prisma, req.tenantId!, {
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          customers: result.customers,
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

    reconciliation: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const reconciliation = await runTenantControllerAction(prisma, req, () =>
          fetchReconciliationReport(prisma, req.tenantId!)
        );
        sendSuccess(res, { reconciliation });
      } catch (err) {
        next(err);
      }
    },
  };
}
