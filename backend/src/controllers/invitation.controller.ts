import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { runTenantControllerAction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS } from '../services/audit.service.js';
import {
  acceptStaffInvitation,
  createStaffInvitation,
  previewInvitationToken,
  getTenantInvitations,
  revokeTenantInvitation,
} from '../services/invitation.service.js';
import { recordHttpAudit } from '../utils/auditHttp.js';
import { setSessionCookie } from '../utils/cookies.js';
import { BadRequestError } from '../utils/errors.js';
import { parseUuidParam } from '../utils/params.js';
import { sendSuccess } from '../utils/response.js';

export function createInvitationController(prisma: PrismaClient) {
  return {
    create: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await runTenantControllerAction(prisma, req, async () => {
          const created = await createStaffInvitation(
            prisma,
            req.tenantId!,
            req.auth!.userId,
            req.body
          );
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.INVITATION_CREATED,
            entityType: 'INVITATION',
            entityId: created.invitation.id,
            metadata: {
              inviteeName: created.invitation.inviteeName,
              staffTitle: created.invitation.staffTitle,
              role: created.invitation.role,
            },
          });
          return created;
        });
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },

    list: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const invitations = await runTenantControllerAction(prisma, req, () =>
          getTenantInvitations(prisma, req.tenantId!)
        );
        sendSuccess(res, { invitations });
      } catch (err) {
        next(err);
      }
    },

    revoke: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const invitationId = parseUuidParam(req.params.id, 'invitation ID');
        await runTenantControllerAction(prisma, req, async () => {
          await revokeTenantInvitation(prisma, invitationId, req.tenantId!);
          await recordHttpAudit(prisma, req, {
            action: AUDIT_ACTIONS.INVITATION_REVOKED,
            entityType: 'INVITATION',
            entityId: invitationId,
          });
        });
        sendSuccess(res, { message: 'Invitation revoked.' });
      } catch (err) {
        next(err);
      }
    },

    preview: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tokenParam = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
        if (!tokenParam || !/^[A-Za-z0-9._-]{8,128}$/.test(tokenParam)) {
          throw new BadRequestError('Invalid invitation token format.', 'INVALID_INVITATION_TOKEN');
        }
        const preview = await previewInvitationToken(prisma, tokenParam);
        sendSuccess(res, preview);
      } catch (err) {
        next(err);
      }
    },

    accept: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await acceptStaffInvitation(prisma, req.body, {
          userAgent: req.get('user-agent'),
          ipAddress: req.ip,
          correlationId: req.correlationId,
        });

        setSessionCookie(res, result.rawToken, result.expiresAt);

        sendSuccess(
          res,
          {
            user: result.user,
            tenant: result.tenant,
            csrfToken: result.csrfToken,
            expiresAt: result.expiresAt,
          },
          201
        );
      } catch (err) {
        next(err);
      }
    },
  };
}
