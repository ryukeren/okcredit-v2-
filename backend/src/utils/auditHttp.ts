import type { PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import { buildAuditIdempotencyKey, recordAuditEvent } from '../services/audit.service.js';

export interface HttpAuditInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Records a sanitized tenant-scoped audit entry derived strictly from verified server context.
 */
export async function recordHttpAudit(
  prisma: PrismaClient,
  req: Request,
  input: HttpAuditInput
): Promise<void> {
  if (!req.tenantId) return;

  const headerIdempotencyKey = req.header('x-idempotency-key')?.trim() ?? null;
  await recordAuditEvent(prisma, {
    tenantId: req.tenantId,
    userId: req.auth?.userId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    correlationId: req.correlationId ?? null,
    idempotencyKey: buildAuditIdempotencyKey(input.action, {
      entityId: input.entityId,
      headerIdempotencyKey,
    }),
    ipAddress: req.ip ?? null,
    metadata: input.metadata ?? null,
  });
}
