import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { listTenantAuditLogs } from '../services/audit.service.js';
import { parseDateRangeQuery } from '../utils/dates.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

export function createAuditController(prisma: PrismaClient) {
  return {
    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 25, 100);
        const action =
          typeof req.query.action === 'string' && req.query.action.trim()
            ? req.query.action.trim().slice(0, 80)
            : undefined;
        const entityType =
          typeof req.query.entityType === 'string' && req.query.entityType.trim()
            ? req.query.entityType.trim().slice(0, 60)
            : undefined;
        const userId =
          typeof req.query.userId === 'string' && req.query.userId.trim()
            ? parseUuidParam(req.query.userId, 'user ID')
            : undefined;
        const search =
          typeof req.query.search === 'string' && req.query.search.trim()
            ? req.query.search.trim()
            : undefined;
        const { dateFrom, dateTo } = parseDateRangeQuery(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          listTenantAuditLogs(prisma, req.tenantId!, {
            action,
            entityType,
            userId,
            search,
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          auditLogs: result.auditLogs,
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
  };
}
