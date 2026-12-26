import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import { getTenantTeamMembers, updateStaffMemberStatus } from '../services/staff.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

export function createStaffController(prisma: PrismaClient) {
  return {
    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const members = await runTenantControllerAction(prisma, req, () =>
          getTenantTeamMembers(prisma, req.tenantId!)
        );
        sendSuccess(res, { members });
      } catch (err) {
        next(err);
      }
    },

    updateStatus: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const targetId = parseUuidParam(req.params.id, 'staff user ID');
        const member = await runTenantControllerAction(prisma, req, async () => {
          const updated = await updateStaffMemberStatus(
            prisma,
            req.tenantId!,
            req.auth!.userId,
            targetId,
            req.body.isActive
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.STAFF_STATUS_CHANGED,
            entityType: 'USER',
            entityId: updated.id,
            metadata: {
              username: updated.username,
              isActive: updated.isActive,
              role: updated.role,
            },
          });
          return updated;
        });
        sendSuccess(res, { member });
      } catch (err) {
        next(err);
      }
    },
  };
}
