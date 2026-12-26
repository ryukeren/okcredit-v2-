import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  createCustomer,
  getCustomerDetails,
  listCustomers,
  removeCustomer,
  toggleCustomerStatus,
  updateCustomer,
} from '../services/customer.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

export function createCustomerController(prisma: PrismaClient) {
  return {
    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 10);
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
        const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
        const status =
          statusRaw === 'active' || statusRaw === 'inactive' ? statusRaw : 'all';

        const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'businessName';
        const sortBy =
          sortByRaw === 'creditLimit' || sortByRaw === 'createdAt'
            ? sortByRaw
            : 'businessName';
        const sortDir = req.query.sortDir === 'desc' ? 'desc' : 'asc';

        const result = await runTenantControllerAction(prisma, req, () =>
          listCustomers(prisma, req.tenantId!, {
            search: search || undefined,
            status,
            sortBy,
            sortDir,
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

    detail: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseUuidParam(req.params.id, 'customer ID');
        const customer = await runTenantControllerAction(prisma, req, () =>
          getCustomerDetails(prisma, customerId, req.tenantId!)
        );
        sendSuccess(res, { customer });
      } catch (err) {
        next(err);
      }
    },

    create: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customer = await runTenantControllerAction(prisma, req, async () => {
          const created = await createCustomer(prisma, req.tenantId!, req.auth!.userId, req.body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.CUSTOMER_CREATED,
            entityType: 'CUSTOMER',
            entityId: created.id,
            metadata: {
              businessName: created.businessName,
              creditLimit: created.creditLimit,
              openingBalance: created.openingBalance,
            },
          });
          return created;
        });
        sendSuccess(res, { customer }, 201);
      } catch (err) {
        next(err);
      }
    },

    update: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseUuidParam(req.params.id, 'customer ID');
        const customer = await runTenantControllerAction(prisma, req, async () => {
          const updated = await updateCustomer(
            prisma,
            customerId,
            req.tenantId!,
            req.auth!.userId,
            req.body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.CUSTOMER_UPDATED,
            entityType: 'CUSTOMER',
            entityId: updated.id,
            metadata: {
              businessName: updated.businessName,
              creditLimit: updated.creditLimit,
            },
          });
          return updated;
        });
        sendSuccess(res, { customer });
      } catch (err) {
        next(err);
      }
    },

    updateStatus: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseUuidParam(req.params.id, 'customer ID');
        const customer = await runTenantControllerAction(prisma, req, async () => {
          const updated = await toggleCustomerStatus(
            prisma,
            customerId,
            req.tenantId!,
            req.body.isActive
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.CUSTOMER_STATUS_CHANGED,
            entityType: 'CUSTOMER',
            entityId: updated.id,
            metadata: { businessName: updated.businessName, isActive: updated.isActive },
          });
          return updated;
        });
        sendSuccess(res, { customer });
      } catch (err) {
        next(err);
      }
    },

    remove: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseUuidParam(req.params.id, 'customer ID');
        await runTenantControllerAction(prisma, req, async () => {
          await removeCustomer(prisma, customerId, req.tenantId!);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.CUSTOMER_DELETED,
            entityType: 'CUSTOMER',
            entityId: customerId,
          });
        });
        sendSuccess(res, { message: 'Customer deleted permanently.' });
      } catch (err) {
        next(err);
      }
    },
  };
}
