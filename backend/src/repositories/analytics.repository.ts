import { Prisma, type PaymentMethod, type PaymentStatus, type PrismaClient } from '@prisma/client';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';
import { getCustomerFinancialSummaryMap } from './ledger.repository.js';

export type TrendGranularity = 'daily' | 'weekly' | 'monthly';

function bucketSqlExpr(col: string, granularity: TrendGranularity): string {
  if (granularity === 'weekly') return `date_trunc('week', ${col} AT TIME ZONE 'UTC')`;
  if (granularity === 'monthly') return `date_trunc('month', ${col} AT TIME ZONE 'UTC')`;
  return `date_trunc('day', ${col} AT TIME ZONE 'UTC')`;
}

function formatBucketLabel(date: Date, granularity: TrendGranularity): string {
  const iso = date.toISOString();
  if (granularity === 'monthly') return iso.slice(0, 7);
  if (granularity === 'weekly') return `W/${iso.slice(0, 10)}`;
  return iso.slice(0, 10);
}

export interface AnalyticsRangeParams {
  dateFrom?: Date;
  dateTo?: Date;
  granularity: TrendGranularity;
}

export async function getAnalyticsOverview(
  prisma: PrismaClient,
  tenantId: string,
  params: AnalyticsRangeParams
) {
  const { dateFrom, dateTo, granularity } = params;

  const orderWhere: Prisma.OrderWhereInput = {
    tenantId,
    status: { not: 'CANCELLED' },
    ...(dateFrom || dateTo
      ? {
          createdAt: {
            ...(dateFrom ? { gte: dateFrom } : {}),
            ...(dateTo ? { lte: dateTo } : {}),
          },
        }
      : {}),
  };

  const paymentWhere: Prisma.PaymentWhereInput = {
    tenantId,
    ...(dateFrom || dateTo
      ? {
          paymentDate: {
            ...(dateFrom ? { gte: dateFrom } : {}),
            ...(dateTo ? { lte: dateTo } : {}),
          },
        }
      : {}),
  };

  const refundWhere: Prisma.PaymentRefundWhereInput = {
    tenantId,
    ...(dateFrom || dateTo
      ? {
          createdAt: {
            ...(dateFrom ? { gte: dateFrom } : {}),
            ...(dateTo ? { lte: dateTo } : {}),
          },
        }
      : {}),
  };

  const [
    orderAgg,
    paymentAgg,
    refundAgg,
    allCustomers,
    statusBreakdownRows,
    methodBreakdownRows,
    refundByMethodRows,
    topCustomerAgg,
    topProductRows,
    salesTrendRaw,
    collectionsTrendRaw,
    refundsTrendRaw,
    ledgerBucketsRaw,
    priorLedgerBalanceRow,
  ] = await Promise.all([
    prisma.order.aggregate({
      where: orderWhere,
      _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
      _count: { id: true },
    }),
    prisma.payment.aggregate({
      where: paymentWhere,
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.paymentRefund.aggregate({
      where: refundWhere,
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.customer.findMany({
      where: { tenantId },
      select: { id: true, businessName: true, creditLimit: true, openingBalance: true, isActive: true },
    }),
    prisma.order.groupBy({
      by: ['paymentStatus'],
      where: orderWhere,
      _count: { id: true },
      _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
    }),
    prisma.payment.groupBy({
      by: ['paymentMethod'],
      where: paymentWhere,
      _count: { id: true },
      _sum: { amount: true },
    }),
    prisma.paymentRefund.groupBy({
      by: ['refundMethod'],
      where: refundWhere,
      _sum: { amount: true },
    }),
    prisma.order.groupBy({
      by: ['customerId'],
      where: orderWhere,
      _count: { id: true },
      _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
      orderBy: { _sum: { totalAmount: 'desc' } },
      take: 6,
    }),
    prisma.$queryRaw<
      Array<{
        product_id: string;
        sku: string;
        product_name: string;
        unit: string;
        units_sold: bigint | number;
        sales_value: Prisma.Decimal;
        cost_value: Prisma.Decimal;
      }>
    >(
      Prisma.sql`
        SELECT
          oi."product_id",
          MAX(oi."sku_snapshot") AS "sku",
          MAX(oi."product_name_snapshot") AS "product_name",
          MAX(oi."unit_snapshot") AS "unit",
          SUM(oi."quantity") AS "units_sold",
          SUM(oi."line_total") AS "sales_value",
          SUM(oi."quantity" * oi."unit_cost_snapshot") AS "cost_value"
        FROM "order_items" oi
        INNER JOIN "orders" o ON o."id" = oi."order_id"
        WHERE oi."tenant_id" = ${tenantId}::uuid
          AND o."status" <> 'CANCELLED'::"OrderStatus"
          ${dateFrom ? Prisma.sql`AND o."created_at" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND o."created_at" <= ${dateTo}` : Prisma.empty}
        GROUP BY oi."product_id"
        ORDER BY SUM(oi."line_total") DESC
        LIMIT 6
      `
    ),
    prisma.$queryRaw<
      Array<{ bucket: Date; sales_value: Prisma.Decimal; order_count: bigint | number }>
    >(
      Prisma.sql`
        SELECT
          ${Prisma.raw(bucketSqlExpr('o."created_at"', granularity))} AS "bucket",
          SUM(o."total_amount") AS "sales_value",
          COUNT(*) AS "order_count"
        FROM "orders" o
        WHERE o."tenant_id" = ${tenantId}::uuid
          AND o."status" <> 'CANCELLED'::"OrderStatus"
          ${dateFrom ? Prisma.sql`AND o."created_at" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND o."created_at" <= ${dateTo}` : Prisma.empty}
        GROUP BY 1
        ORDER BY 1 ASC
      `
    ),
    prisma.$queryRaw<
      Array<{ bucket: Date; collected_amount: Prisma.Decimal; payment_count: bigint | number }>
    >(
      Prisma.sql`
        SELECT
          ${Prisma.raw(bucketSqlExpr('p."payment_date"', granularity))} AS "bucket",
          SUM(p."amount") AS "collected_amount",
          COUNT(*) AS "payment_count"
        FROM "payments" p
        WHERE p."tenant_id" = ${tenantId}::uuid
          ${dateFrom ? Prisma.sql`AND p."payment_date" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND p."payment_date" <= ${dateTo}` : Prisma.empty}
        GROUP BY 1
        ORDER BY 1 ASC
      `
    ),
    prisma.$queryRaw<Array<{ bucket: Date; refunded_amount: Prisma.Decimal }>>(
      Prisma.sql`
        SELECT
          ${Prisma.raw(bucketSqlExpr('pr."created_at"', granularity))} AS "bucket",
          SUM(pr."amount") AS "refunded_amount"
        FROM "payment_refunds" pr
        WHERE pr."tenant_id" = ${tenantId}::uuid
          ${dateFrom ? Prisma.sql`AND pr."created_at" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND pr."created_at" <= ${dateTo}` : Prisma.empty}
        GROUP BY 1
        ORDER BY 1 ASC
      `
    ),
    prisma.$queryRaw<Array<{ bucket: Date; net_delta: Prisma.Decimal }>>(
      Prisma.sql`
        SELECT
          ${Prisma.raw(bucketSqlExpr('e."created_at"', granularity))} AS "bucket",
          SUM(e."debit_amount" - e."credit_amount") AS "net_delta"
        FROM "customer_ledger_entries" e
        WHERE e."tenant_id" = ${tenantId}::uuid
          ${dateFrom ? Prisma.sql`AND e."created_at" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND e."created_at" <= ${dateTo}` : Prisma.empty}
        GROUP BY 1
        ORDER BY 1 ASC
      `
    ),
    dateFrom
      ? prisma.customerLedgerEntry.aggregate({
          where: { tenantId, createdAt: { lt: dateFrom } },
          _sum: { debitAmount: true, creditAmount: true },
        })
      : Promise.resolve({ _sum: { debitAmount: null, creditAmount: null } }),
  ]);

  const customerSummaries = await getCustomerFinancialSummaryMap(prisma, tenantId, allCustomers);

  let currentReceivables = toDecimal(0);
  let advanceCreditTotal = toDecimal(0);
  let unallocatedPaymentPool = toDecimal(0);
  let totalOverdue = toDecimal(0);
  for (const s of customerSummaries.values()) {
    currentReceivables = currentReceivables.plus(toDecimal(s.outstandingBalance));
    advanceCreditTotal = advanceCreditTotal.plus(toDecimal(s.advanceCredit));
    unallocatedPaymentPool = unallocatedPaymentPool.plus(toDecimal(s.unallocatedCredit));
    totalOverdue = totalOverdue.plus(toDecimal(s.overdueAmount));
  }

  const totalSalesValue = toDecimal(orderAgg._sum.totalAmount ?? 0);
  const grossCollected = toDecimal(paymentAgg._sum.amount ?? 0);
  const refundedAmount = toDecimal(refundAgg._sum.amount ?? 0);
  const netCollected = grossCollected.minus(refundedAmount);
  const numberOfOrders = orderAgg._count.id;
  const averageOrderValue =
    numberOfOrders > 0 ? totalSalesValue.div(numberOfOrders) : toDecimal(0);
  const collectionRatePct = totalSalesValue.gt(0)
    ? netCollected.div(totalSalesValue).mul(100)
    : toDecimal(0);

  // Merge chronological buckets cleanly across sales, collections, refunds & cumulative receivables
  const bucketMap = new Map<
    string,
    {
      date: Date;
      label: string;
      salesValue: Prisma.Decimal;
      orderCount: number;
      collectedAmount: Prisma.Decimal;
      ledgerDelta: Prisma.Decimal;
    }
  >();

  const ensureBucket = (d: Date) => {
    const key = d.toISOString();
    let b = bucketMap.get(key);
    if (!b) {
      b = {
        date: d,
        label: formatBucketLabel(d, granularity),
        salesValue: toDecimal(0),
        orderCount: 0,
        collectedAmount: toDecimal(0),
        ledgerDelta: toDecimal(0),
      };
      bucketMap.set(key, b);
    }
    return b;
  };

  for (const row of salesTrendRaw) {
    const b = ensureBucket(new Date(row.bucket));
    b.salesValue = toDecimal(row.sales_value);
    b.orderCount = Number(row.order_count);
  }
  for (const row of collectionsTrendRaw) {
    const b = ensureBucket(new Date(row.bucket));
    b.collectedAmount = b.collectedAmount.plus(toDecimal(row.collected_amount));
  }
  for (const row of refundsTrendRaw) {
    const b = ensureBucket(new Date(row.bucket));
    b.collectedAmount = b.collectedAmount.minus(toDecimal(row.refunded_amount));
  }
  for (const row of ledgerBucketsRaw) {
    const b = ensureBucket(new Date(row.bucket));
    b.ledgerDelta = toDecimal(row.net_delta);
  }

  const sortedBuckets = Array.from(bucketMap.values()).sort(
    (a, b) => a.date.getTime() - b.date.getTime()
  );

  let runningOutstanding = toDecimal(priorLedgerBalanceRow._sum.debitAmount ?? 0).minus(
    toDecimal(priorLedgerBalanceRow._sum.creditAmount ?? 0)
  );
  const trendSeries = sortedBuckets.map((b) => {
    runningOutstanding = runningOutstanding.plus(b.ledgerDelta);
    return {
      bucketDate: b.date.toISOString(),
      label: b.label,
      salesValue: decimalToNumber(b.salesValue),
      orderCount: b.orderCount,
      collectedAmount: decimalToNumber(b.collectedAmount),
      outstandingBalance: decimalToNumber(runningOutstanding.gt(0) ? runningOutstanding : toDecimal(0)),
    };
  });

  // Payment method distribution
  const refundMethodMap = new Map(
    refundByMethodRows.map((r) => [r.refundMethod, toDecimal(r._sum.amount ?? 0)])
  );
  const ALL_METHODS: PaymentMethod[] = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
  const rawMethodMap = new Map(
    methodBreakdownRows.map((r) => [
      r.paymentMethod,
      { count: r._count.id, gross: toDecimal(r._sum.amount ?? 0) },
    ])
  );
  const paymentMethodDistribution = ALL_METHODS.map((method) => {
    const rec = rawMethodMap.get(method);
    const gross = rec?.gross ?? toDecimal(0);
    const ref = refundMethodMap.get(method) ?? toDecimal(0);
    const net = gross.minus(ref);
    return {
      method,
      count: rec?.count ?? 0,
      grossAmount: decimalToNumber(gross),
      refundedAmount: decimalToNumber(ref),
      netAmount: decimalToNumber(net),
    };
  }).filter((m) => m.count > 0 || m.refundedAmount > 0);

  // Order payment status distribution
  const statusMap = new Map(statusBreakdownRows.map((r) => [r.paymentStatus, r]));
  const ALL_PAY_STATUS: PaymentStatus[] = ['PAID', 'PARTIALLY_PAID', 'UNPAID'];
  const orderPaymentBreakdown = ALL_PAY_STATUS.map((st) => {
    const rec = statusMap.get(st);
    return {
      paymentStatus: st,
      orderCount: rec?._count.id ?? 0,
      totalValue: decimalToNumber(rec?._sum.totalAmount ?? 0),
      paidAmount: decimalToNumber(rec?._sum.paidAmount ?? 0),
      dueAmount: decimalToNumber(rec?._sum.dueAmount ?? 0),
    };
  });

  // Top customers joined with names & reconciled balance
  const customerNameMap = new Map(allCustomers.map((c) => [c.id, c.businessName]));
  const topCustomers = topCustomerAgg.map((row) => {
    const s = customerSummaries.get(row.customerId);
    return {
      customerId: row.customerId,
      businessName: customerNameMap.get(row.customerId) ?? 'Customer',
      orderCount: row._count.id,
      salesValue: decimalToNumber(row._sum.totalAmount ?? 0),
      allocatedCollected: decimalToNumber(row._sum.paidAmount ?? 0),
      dueAmount: decimalToNumber(row._sum.dueAmount ?? 0),
      currentOutstanding: s?.outstandingBalance ?? 0,
    };
  });

  // Best-selling products
  const bestSellingProducts = topProductRows.map((p) => {
    const salesVal = toDecimal(p.sales_value);
    const costVal = toDecimal(p.cost_value);
    return {
      productId: p.product_id,
      sku: p.sku,
      name: p.product_name,
      unit: p.unit,
      unitsSold: Number(p.units_sold),
      salesValue: decimalToNumber(salesVal),
      estimatedCost: decimalToNumber(costVal),
      grossMargin: decimalToNumber(salesVal.minus(costVal)),
    };
  });

  return {
    kpis: {
      totalSalesValue: decimalToNumber(totalSalesValue),
      grossCollected: decimalToNumber(grossCollected),
      refundedAmount: decimalToNumber(refundedAmount),
      amountCollected: decimalToNumber(netCollected),
      outstandingReceivables: decimalToNumber(currentReceivables),
      rangeOrdersDue: decimalToNumber(orderAgg._sum.dueAmount ?? 0),
      unallocatedCustomerCredit: decimalToNumber(unallocatedPaymentPool),
      advanceCreditBalance: decimalToNumber(advanceCreditTotal),
      overdueReceivables: decimalToNumber(totalOverdue),
      numberOfOrders,
      numberOfPayments: paymentAgg._count.id,
      averageOrderValue: decimalToNumber(averageOrderValue),
      collectionRate: decimalToNumber(collectionRatePct),
    },
    trends: trendSeries,
    paymentMethodDistribution,
    orderPaymentBreakdown,
    topCustomers,
    bestSellingProducts,
  };
}

export async function getSalesReport(
  prisma: PrismaClient,
  tenantId: string,
  params: AnalyticsRangeParams
) {
  const analytics = await getAnalyticsOverview(prisma, tenantId, params);
  return {
    granularity: params.granularity,
    summary: {
      totalSalesValue: analytics.kpis.totalSalesValue,
      amountCollected: analytics.kpis.amountCollected,
      rangeOrdersDue: analytics.kpis.rangeOrdersDue,
      numberOfOrders: analytics.kpis.numberOfOrders,
      averageOrderValue: analytics.kpis.averageOrderValue,
      collectionRate: analytics.kpis.collectionRate,
    },
    buckets: analytics.trends,
    orderPaymentBreakdown: analytics.orderPaymentBreakdown,
  };
}

export async function getProductSalesReport(
  prisma: PrismaClient,
  tenantId: string,
  params: { dateFrom?: Date; dateTo?: Date; skip: number; limit: number }
) {
  const { dateFrom, dateTo, skip, limit } = params;

  const [countRows, rows] = await Promise.all([
    prisma.$queryRaw<Array<{ cnt: bigint | number }>>(
      Prisma.sql`
        SELECT COUNT(DISTINCT oi."product_id") AS "cnt"
        FROM "order_items" oi
        INNER JOIN "orders" o ON o."id" = oi."order_id"
        WHERE oi."tenant_id" = ${tenantId}::uuid
          AND o."status" <> 'CANCELLED'::"OrderStatus"
          ${dateFrom ? Prisma.sql`AND o."created_at" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND o."created_at" <= ${dateTo}` : Prisma.empty}
      `
    ),
    prisma.$queryRaw<
      Array<{
        product_id: string;
        sku: string;
        product_name: string;
        unit: string;
        order_count: bigint | number;
        units_sold: bigint | number;
        sales_value: Prisma.Decimal;
        cost_value: Prisma.Decimal;
      }>
    >(
      Prisma.sql`
        SELECT
          oi."product_id",
          MAX(oi."sku_snapshot") AS "sku",
          MAX(oi."product_name_snapshot") AS "product_name",
          MAX(oi."unit_snapshot") AS "unit",
          COUNT(DISTINCT oi."order_id") AS "order_count",
          SUM(oi."quantity") AS "units_sold",
          SUM(oi."line_total") AS "sales_value",
          SUM(oi."quantity" * oi."unit_cost_snapshot") AS "cost_value"
        FROM "order_items" oi
        INNER JOIN "orders" o ON o."id" = oi."order_id"
        WHERE oi."tenant_id" = ${tenantId}::uuid
          AND o."status" <> 'CANCELLED'::"OrderStatus"
          ${dateFrom ? Prisma.sql`AND o."created_at" >= ${dateFrom}` : Prisma.empty}
          ${dateTo ? Prisma.sql`AND o."created_at" <= ${dateTo}` : Prisma.empty}
        GROUP BY oi."product_id"
        ORDER BY SUM(oi."line_total") DESC
        OFFSET ${skip} LIMIT ${limit}
      `
    ),
  ]);

  const total = Number(countRows[0]?.cnt ?? 0);
  return {
    total,
    products: rows.map((p) => {
      const salesValue = toDecimal(p.sales_value);
      const costValue = toDecimal(p.cost_value);
      return {
        productId: p.product_id,
        sku: p.sku,
        name: p.product_name,
        unit: p.unit,
        orderCount: Number(p.order_count),
        unitsSold: Number(p.units_sold),
        salesValue: decimalToNumber(salesValue),
        estimatedCost: decimalToNumber(costValue),
        grossMargin: decimalToNumber(salesValue.minus(costValue)),
      };
    }),
  };
}

export async function getTopCustomersReport(
  prisma: PrismaClient,
  tenantId: string,
  params: { dateFrom?: Date; dateTo?: Date; skip: number; limit: number }
) {
  const { dateFrom, dateTo, skip, limit } = params;

  const orderWhere: Prisma.OrderWhereInput = {
    tenantId,
    status: { not: 'CANCELLED' },
    ...(dateFrom || dateTo
      ? {
          createdAt: {
            ...(dateFrom ? { gte: dateFrom } : {}),
            ...(dateTo ? { lte: dateTo } : {}),
          },
        }
      : {}),
  };

  const [distinctCustGroups, grouped] = await Promise.all([
    prisma.order.groupBy({ by: ['customerId'], where: orderWhere }),
    prisma.order.groupBy({
      by: ['customerId'],
      where: orderWhere,
      _count: { id: true },
      _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
      orderBy: { _sum: { totalAmount: 'desc' } },
      skip,
      take: limit,
    }),
  ]);

  const total = distinctCustGroups.length;
  const ids = grouped.map((g) => g.customerId);
  const customers = ids.length
    ? await prisma.customer.findMany({
        where: { tenantId, id: { in: ids } },
        select: { id: true, businessName: true, phone: true, creditLimit: true, openingBalance: true },
      })
    : [];
  const summaryMap = await getCustomerFinancialSummaryMap(prisma, tenantId, customers);
  const custMap = new Map(customers.map((c) => [c.id, c]));

  return {
    total,
    customers: grouped.map((g) => {
      const c = custMap.get(g.customerId);
      const s = summaryMap.get(g.customerId);
      return {
        customerId: g.customerId,
        businessName: c?.businessName ?? 'Customer',
        phone: c?.phone ?? null,
        orderCount: g._count.id,
        salesValue: decimalToNumber(g._sum.totalAmount ?? 0),
        allocatedCollected: decimalToNumber(g._sum.paidAmount ?? 0),
        rangeOrdersDue: decimalToNumber(g._sum.dueAmount ?? 0),
        currentOutstanding: s?.outstandingBalance ?? 0,
        unallocatedCredit: s?.unallocatedCredit ?? 0,
      };
    }),
  };
}

export async function getOutstandingReport(
  prisma: PrismaClient,
  tenantId: string,
  params: { search?: string; onlyWithBalance?: boolean; skip: number; limit: number }
) {
  const customers = await prisma.customer.findMany({
    where: {
      tenantId,
      ...(params.search
        ? {
            OR: [
              { businessName: { contains: params.search, mode: 'insensitive' } },
              { contactPerson: { contains: params.search, mode: 'insensitive' } },
              { phone: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: { businessName: 'asc' },
  });

  const summaryMap = await getCustomerFinancialSummaryMap(prisma, tenantId, customers);

  let totalReceivables = toDecimal(0);
  let totalOpenOrdersDue = toDecimal(0);
  let totalUnallocatedCredit = toDecimal(0);
  let totalAdvanceCredit = toDecimal(0);
  let totalOverdue = toDecimal(0);
  let customersWithDueCount = 0;

  const enriched = customers.map((c) => {
    const summary = summaryMap.get(c.id)!;
    totalReceivables = totalReceivables.plus(toDecimal(summary.outstandingBalance));
    totalOpenOrdersDue = totalOpenOrdersDue.plus(toDecimal(summary.activeOrdersDue));
    totalUnallocatedCredit = totalUnallocatedCredit.plus(toDecimal(summary.unallocatedCredit));
    totalAdvanceCredit = totalAdvanceCredit.plus(toDecimal(summary.advanceCredit));
    totalOverdue = totalOverdue.plus(toDecimal(summary.overdueAmount));
    if (summary.outstandingBalance > 0) customersWithDueCount += 1;

    return {
      id: c.id,
      businessName: c.businessName,
      contactPerson: c.contactPerson,
      phone: c.phone,
      isActive: c.isActive,
      ...summary,
    };
  });

  const filtered = params.onlyWithBalance
    ? enriched.filter(
        (c) => c.outstandingBalance > 0 || c.advanceCredit > 0 || c.unallocatedCredit > 0
      )
    : enriched;

  filtered.sort((a, b) => b.outstandingBalance - a.outstandingBalance || a.businessName.localeCompare(b.businessName));

  const paginated = filtered.slice(params.skip, params.skip + params.limit);

  return {
    summary: {
      totalReceivables: decimalToNumber(totalReceivables),
      totalOpenOrdersDue: decimalToNumber(totalOpenOrdersDue),
      totalUnallocatedCredit: decimalToNumber(totalUnallocatedCredit),
      totalAdvanceCredit: decimalToNumber(totalAdvanceCredit),
      totalOverdue: decimalToNumber(totalOverdue),
      customersWithDueCount,
      totalCustomers: customers.length,
    },
    total: filtered.length,
    customers: paginated,
  };
}
