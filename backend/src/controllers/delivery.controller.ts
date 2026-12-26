import type { NextFunction, Request, Response } from 'express';
import { DeliveryStatus, type PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  assignDeliveryStaff,
  getDeliveryDetails,
  listMyAssignedDeliveries,
  listOwnerDeliveries,
  rescheduleDelivery,
  updateDeliveryStatus,
} from '../services/delivery.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parsePagination } from '../utils/pagination.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

const DELIVERY_STATUSES = new Set<string>(Object.values(DeliveryStatus));

export function createDeliveryController(prisma: PrismaClient) {
  return {
    listAll: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 15);
        const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined;
        const status =
          statusRaw && DELIVERY_STATUSES.has(statusRaw) ? (statusRaw as DeliveryStatus) : undefined;
        const assignedStaffId =
          typeof req.query.assignedStaffId === 'string' && req.query.assignedStaffId.trim()
            ? parseUuidParam(req.query.assignedStaffId, 'staff ID')
            : undefined;
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;

        const result = await runTenantControllerAction(prisma, req, () =>
          listOwnerDeliveries(prisma, req.tenantId!, {
            status,
            assignedStaffId,
            search: search || undefined,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          deliveries: result.deliveries,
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

    listMine: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, 20);
        const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined;
        const status =
          statusRaw && DELIVERY_STATUSES.has(statusRaw) ? (statusRaw as DeliveryStatus) : undefined;

        const result = await runTenantControllerAction(prisma, req, () =>
          listMyAssignedDeliveries(prisma, req.tenantId!, req.auth!.userId, {
            status,
            skip,
            limit,
          })
        );

        sendSuccess(res, {
          deliveries: result.deliveries,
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
        const deliveryId = parseUuidParam(req.params.id, 'delivery ID');
        const delivery = await runTenantControllerAction(prisma, req, () =>
          getDeliveryDetails(prisma, deliveryId, req.tenantId!, {
            userId: req.auth!.userId,
            role: req.auth!.role,
          })
        );
        sendSuccess(res, { delivery });
      } catch (err) {
        next(err);
      }
    },

    assign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const deliveryId = parseUuidParam(req.params.id, 'delivery ID');
        const delivery = await runTenantControllerAction(prisma, req, async () => {
          const updated = await assignDeliveryStaff(prisma, deliveryId, req.tenantId!, req.body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.DELIVERY_STAFF_ASSIGNED,
            entityType: 'DELIVERY',
            entityId: updated.id,
            metadata: {
              deliveryNumber: updated.deliveryNumber,
              assignedStaffId: updated.assignedStaffId,
            },
          });
          return updated;
        });
        sendSuccess(res, { delivery });
      } catch (err) {
        next(err);
      }
    },

    reschedule: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const deliveryId = parseUuidParam(req.params.id, 'delivery ID');
        const delivery = await runTenantControllerAction(prisma, req, async () => {
          const updated = await rescheduleDelivery(prisma, deliveryId, req.tenantId!, req.body);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.DELIVERY_RESCHEDULED,
            entityType: 'DELIVERY',
            entityId: updated.id,
            metadata: {
              deliveryNumber: updated.deliveryNumber,
              deliveryStatus: updated.deliveryStatus,
            },
          });
          return updated;
        });
        sendSuccess(res, { delivery });
      } catch (err) {
        next(err);
      }
    },

    updateStatus: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const deliveryId = parseUuidParam(req.params.id, 'delivery ID');
        const delivery = await runTenantControllerAction(prisma, req, async () => {
          const updated = await updateDeliveryStatus(
            prisma,
            deliveryId,
            req.tenantId!,
            { userId: req.auth!.userId, role: req.auth!.role },
            req.body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.DELIVERY_STATUS_CHANGED,
            entityType: 'DELIVERY',
            entityId: updated.id,
            metadata: {
              deliveryNumber: updated.deliveryNumber,
              deliveryStatus: updated.deliveryStatus,
            },
          });
          return updated;
        });
        sendSuccess(res, { delivery });
      } catch (err) {
        next(err);
      }
    },
  };
}
