import type { Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { checkDatabaseHealth } from '../config/prisma.js';
import { sendError, sendSuccess } from '../utils/response.js';

export function createHealthController(prisma: PrismaClient) {
  return async (_req: Request, res: Response) => {
    try {
      await checkDatabaseHealth(prisma);
      sendSuccess(res, {
        status: 'ok',
        service: 'okcredit-v2-backend',
        phase: 'phase-4',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Database health check failed.');
    }
  };
}
