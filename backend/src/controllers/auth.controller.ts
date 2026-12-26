import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import {
  loginWithCredentials,
  logoutSession,
  registerOwnerAccount,
} from '../services/auth.service.js';
import { clearSessionCookie, setSessionCookie } from '../utils/cookies.js';
import { sendSuccess } from '../utils/response.js';

export function createAuthController(prisma: PrismaClient) {
  return {
    registerOwner: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await registerOwnerAccount(prisma, req.body, {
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

    login: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await loginWithCredentials(prisma, req.body, {
          userAgent: req.get('user-agent'),
          ipAddress: req.ip,
          correlationId: req.correlationId,
        });

        setSessionCookie(res, result.rawToken, result.expiresAt);
        sendSuccess(res, {
          user: result.user,
          tenant: result.tenant,
          csrfToken: result.csrfToken,
          expiresAt: result.expiresAt,
        });
      } catch (err) {
        next(err);
      }
    },

    logout: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (req.auth) {
          await logoutSession(prisma, req.auth.sessionId, req.auth.tenantId, req.auth.userId, {
            ipAddress: req.ip,
            correlationId: req.correlationId,
          });
        }
        clearSessionCookie(res);
        sendSuccess(res, { message: 'Signed out successfully.' });
      } catch (err) {
        next(err);
      }
    },

    me: async (req: Request, res: Response) => {
      sendSuccess(res, {
        user: req.auth!.user,
        tenant: req.auth!.tenant,
        csrfToken: req.auth!.csrfToken,
      });
    },
  };
}
