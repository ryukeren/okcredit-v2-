import type { PaymentMethod, PrismaClient } from '@prisma/client';
import {
  getAnalyticsOverview,
  getOutstandingReport,
  getProductSalesReport,
  getSalesReport,
  getTopCustomersReport,
  type AnalyticsRangeParams,
} from '../repositories/analytics.repository.js';
import { listPaymentsByTenant } from '../repositories/payment.repository.js';
import { runFinancialReconciliation } from '../repositories/reconciliation.repository.js';

export async function fetchAnalyticsOverview(
  prisma: PrismaClient,
  tenantId: string,
  params: AnalyticsRangeParams
) {
  return getAnalyticsOverview(prisma, tenantId, params);
}

export async function fetchSalesReport(
  prisma: PrismaClient,
  tenantId: string,
  params: AnalyticsRangeParams
) {
  return getSalesReport(prisma, tenantId, params);
}

export async function fetchCollectionsReport(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    dateFrom?: Date;
    dateTo?: Date;
    paymentMethod?: PaymentMethod;
    skip: number;
    limit: number;
  }
) {
  const [analytics, paginated] = await Promise.all([
    getAnalyticsOverview(prisma, tenantId, {
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      granularity: 'daily',
    }),
    listPaymentsByTenant(prisma, tenantId, {
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      paymentMethod: params.paymentMethod,
      skip: params.skip,
      limit: params.limit,
    }),
  ]);

  return {
    summary: {
      grossCollected: analytics.kpis.grossCollected,
      refundedAmount: analytics.kpis.refundedAmount,
      netCollected: analytics.kpis.amountCollected,
      unallocatedCustomerCredit: analytics.kpis.unallocatedCustomerCredit,
      numberOfPayments: analytics.kpis.numberOfPayments,
      collectionRate: analytics.kpis.collectionRate,
    },
    methodBreakdown: analytics.paymentMethodDistribution,
    total: paginated.total,
    payments: paginated.payments,
  };
}

export async function fetchOutstandingReport(
  prisma: PrismaClient,
  tenantId: string,
  params: { search?: string; onlyWithBalance?: boolean; skip: number; limit: number }
) {
  return getOutstandingReport(prisma, tenantId, params);
}

export async function fetchProductSalesReport(
  prisma: PrismaClient,
  tenantId: string,
  params: { dateFrom?: Date; dateTo?: Date; skip: number; limit: number }
) {
  return getProductSalesReport(prisma, tenantId, params);
}

export async function fetchTopCustomersReport(
  prisma: PrismaClient,
  tenantId: string,
  params: { dateFrom?: Date; dateTo?: Date; skip: number; limit: number }
) {
  return getTopCustomersReport(prisma, tenantId, params);
}

export async function fetchReconciliationReport(prisma: PrismaClient, tenantId: string) {
  return runFinancialReconciliation(prisma, tenantId);
}
