import type { NextFunction, Request, Response } from 'express';
import { LedgerEntryType, type PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  getCustomerStatement,
  getFinancialReconciliationReport,
  listLedgerEntries,
  recordLedgerAdjustment,
} from '../services/ledger.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parseDateRangeQuery } from '../utils/dates.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

const LEDGER_TYPES = new Set<string>(Object.values(LedgerEntryType));

export function createLedgerController(prisma: PrismaClient) {
  return {
    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 20);
        const customerId =
          typeof req.query.customerId === 'string' && req.query.customerId.trim()
            ? parseUuidParam(req.query.customerId, 'customer ID')
            : undefined;
        const entryRaw = typeof req.query.entryType === 'string' ? req.query.entryType : undefined;
        const entryType =
          entryRaw && LEDGER_TYPES.has(entryRaw) ? (entryRaw as LedgerEntryType) : undefined;
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
        const { dateFrom, dateTo } = parseDateRangeQuery(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          listLedgerEntries(prisma, req.tenantId!, {
            customerId,
            entryType,
            search: search || undefined,
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          entries: result.entries,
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

    statement: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseUuidParam(req.params.customerId, 'customer ID');
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 50, 200);
        const { dateFrom, dateTo } = parseDateRangeQuery(req);

        const result = await runTenantControllerAction(prisma, req, () =>
          getCustomerStatement(prisma, req.tenantId!, customerId, {
            dateFrom,
            dateTo,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          customer: result.customer,
          periodSummary: result.periodSummary,
          transactions: result.transactions,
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

    createAdjustment: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseUuidParam(req.params.customerId, 'customer ID');
        const idempotencyHeader = req.header('x-idempotency-key')?.trim();
        const body = {
          ...req.body,
          ...(idempotencyHeader && !req.body.idempotencyKey
            ? { idempotencyKey: idempotencyHeader }
            : {}),
        };
        const result = await runTenantControllerAction(prisma, req, async () => {
          const outcome = await recordLedgerAdjustment(
            prisma,
            req.tenantId!,
            req.auth!.userId,
            customerId,
            body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.LEDGER_ADJUSTMENT_CREATED,
            entityType: 'LEDGER_ENTRY',
            entityId: outcome.entry.id,
            metadata: {
              customerId,
              entryType: outcome.entry.entryType,
              debitAmount: outcome.entry.debitAmount,
              creditAmount: outcome.entry.creditAmount,
            },
          });
          return outcome;
        });
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },

    reconcile: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const report = await runTenantControllerAction(prisma, req, () =>
          getFinancialReconciliationReport(prisma, req.tenantId!)
        );
        sendSuccess(res, { reconciliation: report });
      } catch (err) {
        next(err);
      }
    },
  };
}
