import type { LedgerEntryType, PrismaClient } from '@prisma/client';
import {
  createManualLedgerAdjustmentTransaction,
  getCustomerStatementByTenant,
  listLedgerEntriesByTenant,
} from '../repositories/ledger.repository.js';
import { runFinancialReconciliation } from '../repositories/reconciliation.repository.js';
import { NotFoundError } from '../utils/errors.js';
import type { LedgerAdjustmentInput } from '../validators/ledger.validators.js';

export async function listLedgerEntries(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    customerId?: string;
    entryType?: LedgerEntryType;
    search?: string;
    dateFrom?: Date;
    dateTo?: Date;
    skip: number;
    limit: number;
  }
) {
  return listLedgerEntriesByTenant(prisma, tenantId, params);
}

export async function getCustomerStatement(
  prisma: PrismaClient,
  tenantId: string,
  customerId: string,
  params: { dateFrom?: Date; dateTo?: Date; skip: number; limit: number }
) {
  const statement = await getCustomerStatementByTenant(prisma, tenantId, customerId, params);
  if (!statement) {
    throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
  }
  return statement;
}

export async function recordLedgerAdjustment(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  customerId: string,
  input: LedgerAdjustmentInput
) {
  return createManualLedgerAdjustmentTransaction(prisma, tenantId, userId, customerId, input);
}

export async function getFinancialReconciliationReport(prisma: PrismaClient, tenantId: string) {
  return runFinancialReconciliation(prisma, tenantId);
}
