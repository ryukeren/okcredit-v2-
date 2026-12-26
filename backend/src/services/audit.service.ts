import type { PrismaClient } from '@prisma/client';
import {
  insertAuditLog,
  listAuditLogsByTenant,
  type AuditLogFilterParams,
  type CreateAuditLogRecord,
  type DbClient,
} from '../repositories/audit.repository.js';

export const AUDIT_ACTIONS = {
  OWNER_REGISTERED: 'OWNER_REGISTERED',
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT',
  INVITATION_CREATED: 'INVITATION_CREATED',
  INVITATION_REVOKED: 'INVITATION_REVOKED',
  INVITATION_ACCEPTED: 'INVITATION_ACCEPTED',
  STAFF_STATUS_CHANGED: 'STAFF_STATUS_CHANGED',
  CUSTOMER_CREATED: 'CUSTOMER_CREATED',
  CUSTOMER_UPDATED: 'CUSTOMER_UPDATED',
  CUSTOMER_STATUS_CHANGED: 'CUSTOMER_STATUS_CHANGED',
  CUSTOMER_DELETED: 'CUSTOMER_DELETED',
  PRODUCT_CREATED: 'PRODUCT_CREATED',
  PRODUCT_UPDATED: 'PRODUCT_UPDATED',
  PRODUCT_STATUS_CHANGED: 'PRODUCT_STATUS_CHANGED',
  PRODUCT_DELETED: 'PRODUCT_DELETED',
  PRODUCT_THRESHOLD_UPDATED: 'PRODUCT_THRESHOLD_UPDATED',
  STOCK_MOVEMENT_RECORDED: 'STOCK_MOVEMENT_RECORDED',
  ORDER_CREATED: 'ORDER_CREATED',
  ORDER_CANCELLED: 'ORDER_CANCELLED',
  DELIVERY_STAFF_ASSIGNED: 'DELIVERY_STAFF_ASSIGNED',
  DELIVERY_RESCHEDULED: 'DELIVERY_RESCHEDULED',
  DELIVERY_STATUS_CHANGED: 'DELIVERY_STATUS_CHANGED',
  PAYMENT_RECORDED: 'PAYMENT_RECORDED',
  PAYMENT_ALLOCATED: 'PAYMENT_ALLOCATED',
  LEDGER_ADJUSTMENT_CREATED: 'LEDGER_ADJUSTMENT_CREATED',
} as const;

export function buildAuditIdempotencyKey(
  action: string,
  opts: { entityId?: string | null; headerIdempotencyKey?: string | null }
): string | null {
  if (opts.headerIdempotencyKey && opts.headerIdempotencyKey.trim()) {
    return `${action}:hdr:${opts.headerIdempotencyKey.trim()}`;
  }
  if (
    opts.entityId &&
    (action === AUDIT_ACTIONS.OWNER_REGISTERED ||
      action === AUDIT_ACTIONS.INVITATION_ACCEPTED ||
      action === AUDIT_ACTIONS.INVITATION_CREATED ||
      action === AUDIT_ACTIONS.CUSTOMER_CREATED ||
      action === AUDIT_ACTIONS.PRODUCT_CREATED ||
      action === AUDIT_ACTIONS.STOCK_MOVEMENT_RECORDED ||
      action === AUDIT_ACTIONS.ORDER_CREATED ||
      action === AUDIT_ACTIONS.ORDER_CANCELLED ||
      action === AUDIT_ACTIONS.PAYMENT_RECORDED ||
      action === AUDIT_ACTIONS.LEDGER_ADJUSTMENT_CREATED)
  ) {
    return `${action}:ent:${opts.entityId}`;
  }
  return null;
}

export async function recordAuditEvent(db: DbClient, input: CreateAuditLogRecord): Promise<void> {
  await insertAuditLog(db, input);
}

export async function listTenantAuditLogs(
  prisma: PrismaClient,
  tenantId: string,
  params: AuditLogFilterParams
) {
  return listAuditLogsByTenant(prisma, tenantId, params);
}
