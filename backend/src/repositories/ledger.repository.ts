import {
  LedgerEntryType,
  LedgerReferenceType,
  Prisma,
  type PrismaClient,
} from '@prisma/client';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';
import type { LedgerAdjustmentInput } from '../validators/ledger.validators.js';

export type PrismaDb = PrismaClient | Prisma.TransactionClient;

export interface CustomerFinancialSummary {
  openingBalance: number;
  totalOrders: number;
  totalOrdersPaid: number;
  activeOrdersDue: number;
  grossPayments: number;
  totalRefunds: number;
  totalPayments: number;
  unallocatedCredit: number;
  netLedgerBalance: number;
  outstandingBalance: number;
  advanceCredit: number;
  overdueAmount: number;
  creditLimit: number;
  availableCredit: number;
}

export interface AppendLedgerInput {
  tenantId: string;
  customerId: string;
  entryType: LedgerEntryType;
  debitAmount: Prisma.Decimal | number | string;
  creditAmount: Prisma.Decimal | number | string;
  referenceType: LedgerReferenceType;
  referenceId?: string | null;
  referenceNumber?: string | null;
  idempotencyKey?: string | null;
  description: string;
  createdBy: string;
}

export function serializeLedgerEntry(entry: {
  id: string;
  tenantId: string;
  customerId: string;
  entryType: LedgerEntryType;
  debitAmount: Prisma.Decimal;
  creditAmount: Prisma.Decimal;
  balanceAfter: Prisma.Decimal;
  referenceType: LedgerReferenceType;
  referenceId: string | null;
  referenceNumber: string | null;
  idempotencyKey: string | null;
  description: string;
  createdBy: string;
  createdAt: Date;
  customer?: { id: string; businessName: string } | null;
  createdByUser?: { id: string; fullName: string; username: string } | null;
}) {
  return {
    id: entry.id,
    tenantId: entry.tenantId,
    customerId: entry.customerId,
    entryType: entry.entryType,
    debitAmount: decimalToNumber(entry.debitAmount),
    creditAmount: decimalToNumber(entry.creditAmount),
    balanceAfter: decimalToNumber(entry.balanceAfter),
    referenceType: entry.referenceType,
    referenceId: entry.referenceId,
    referenceNumber: entry.referenceNumber,
    description: entry.description,
    createdBy: entry.createdByUser ?? { id: entry.createdBy, fullName: 'System', username: 'system' },
    customer: entry.customer ?? undefined,
    createdAt: entry.createdAt,
  };
}

export async function computeCurrentLedgerBalanceTx(
  db: PrismaDb,
  tenantId: string,
  customerId: string
): Promise<Prisma.Decimal> {
  const agg = await db.customerLedgerEntry.aggregate({
    where: { tenantId, customerId },
    _sum: { debitAmount: true, creditAmount: true },
  });
  const debits = toDecimal(agg._sum.debitAmount ?? 0);
  const credits = toDecimal(agg._sum.creditAmount ?? 0);
  return debits.minus(credits);
}

/**
 * Appends an immutable entry to customer_ledger_entries.
 * Callers mutating balances MUST already hold SELECT ... FOR UPDATE on the customer row.
 */
export async function appendLedgerEntryTx(tx: Prisma.TransactionClient, input: AppendLedgerInput) {
  const debit = toDecimal(input.debitAmount);
  const credit = toDecimal(input.creditAmount);

  if (debit.lt(0) || credit.lt(0) || (debit.gt(0) && credit.gt(0)) || (debit.eq(0) && credit.eq(0))) {
    throw new Error('Ledger entry must have exactly one positive non-zero side (debit or credit).');
  }

  if (input.idempotencyKey) {
    const existing = await tx.customerLedgerEntry.findFirst({
      where: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      throw new ConflictError(
        'Duplicate financial ledger posting blocked by idempotency constraint.',
        'DUPLICATE_LEDGER_POSTING'
      );
    }
  }

  const currentBalance = await computeCurrentLedgerBalanceTx(tx, input.tenantId, input.customerId);
  const balanceAfter = currentBalance.plus(debit).minus(credit);

  const created = await tx.customerLedgerEntry.create({
    data: {
      tenantId: input.tenantId,
      customerId: input.customerId,
      entryType: input.entryType,
      debitAmount: debit,
      creditAmount: credit,
      balanceAfter,
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      referenceNumber: input.referenceNumber ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      description: input.description,
      createdBy: input.createdBy,
    },
    include: {
      customer: { select: { id: true, businessName: true } },
      createdByUser: { select: { id: true, fullName: true, username: true } },
    },
  });

  return serializeLedgerEntry(created);
}

export async function getCustomerFinancialSummaryMap(
  db: PrismaDb,
  tenantId: string,
  customers: Array<{
    id: string;
    creditLimit: Prisma.Decimal | number | string;
    openingBalance: Prisma.Decimal | number | string;
  }>
): Promise<Map<string, CustomerFinancialSummary>> {
  const result = new Map<string, CustomerFinancialSummary>();
  if (customers.length === 0) return result;

  const ids = customers.map((c) => c.id);
  const now = new Date();

  const [ledgerAggs, orderAggs, overdueAggs, paymentAggs, refundAggs] = await Promise.all([
    db.customerLedgerEntry.groupBy({
      by: ['customerId'],
      where: { tenantId, customerId: { in: ids } },
      _sum: { debitAmount: true, creditAmount: true },
    }),
    db.order.groupBy({
      by: ['customerId'],
      where: { tenantId, customerId: { in: ids }, status: { not: 'CANCELLED' } },
      _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
    }),
    db.order.groupBy({
      by: ['customerId'],
      where: {
        tenantId,
        customerId: { in: ids },
        status: { not: 'CANCELLED' },
        dueDate: { lt: now },
        dueAmount: { gt: 0 },
      },
      _sum: { dueAmount: true },
    }),
    db.payment.groupBy({
      by: ['customerId'],
      where: { tenantId, customerId: { in: ids } },
      _sum: { amount: true },
    }),
    db.paymentRefund.groupBy({
      by: ['customerId'],
      where: { tenantId, customerId: { in: ids } },
      _sum: { amount: true },
    }),
  ]);

  const ledgerMap = new Map(
    ledgerAggs.map((row) => [
      row.customerId,
      toDecimal(row._sum.debitAmount ?? 0).minus(toDecimal(row._sum.creditAmount ?? 0)),
    ])
  );
  const orderMap = new Map(orderAggs.map((row) => [row.customerId, row._sum]));
  const overdueMap = new Map(overdueAggs.map((row) => [row.customerId, toDecimal(row._sum.dueAmount ?? 0)]));
  const payMap = new Map(paymentAggs.map((row) => [row.customerId, toDecimal(row._sum.amount ?? 0)]));
  const refundMap = new Map(refundAggs.map((row) => [row.customerId, toDecimal(row._sum.amount ?? 0)]));

  for (const cust of customers) {
    const creditLimit = toDecimal(cust.creditLimit);
    const openingBalance = toDecimal(cust.openingBalance);
    const ord = orderMap.get(cust.id);
    const totalOrders = toDecimal(ord?.totalAmount ?? 0);
    const totalOrdersPaid = toDecimal(ord?.paidAmount ?? 0);
    const activeOrdersDue = toDecimal(ord?.dueAmount ?? 0);
    const overdueAmount = overdueMap.get(cust.id) ?? toDecimal(0);
    const grossPayments = payMap.get(cust.id) ?? toDecimal(0);
    const totalRefunds = refundMap.get(cust.id) ?? toDecimal(0);
    const totalPayments = grossPayments.minus(totalRefunds);

    const netLedgerBalance = ledgerMap.get(cust.id) ?? toDecimal(0);
    const outstandingBalance = netLedgerBalance.gt(0) ? netLedgerBalance : toDecimal(0);
    const advanceCredit = netLedgerBalance.lt(0) ? netLedgerBalance.abs() : toDecimal(0);
    const unallocatedRaw = totalPayments.minus(totalOrdersPaid);
    const unallocatedCredit = unallocatedRaw.gt(0) ? unallocatedRaw : toDecimal(0);
    const availableCredit = creditLimit.gt(outstandingBalance)
      ? creditLimit.minus(outstandingBalance)
      : toDecimal(0);

    result.set(cust.id, {
      openingBalance: decimalToNumber(openingBalance),
      totalOrders: decimalToNumber(totalOrders),
      totalOrdersPaid: decimalToNumber(totalOrdersPaid),
      activeOrdersDue: decimalToNumber(activeOrdersDue),
      grossPayments: decimalToNumber(grossPayments),
      totalRefunds: decimalToNumber(totalRefunds),
      totalPayments: decimalToNumber(totalPayments),
      unallocatedCredit: decimalToNumber(unallocatedCredit),
      netLedgerBalance: decimalToNumber(netLedgerBalance),
      outstandingBalance: decimalToNumber(outstandingBalance),
      advanceCredit: decimalToNumber(advanceCredit),
      overdueAmount: decimalToNumber(overdueAmount),
      creditLimit: decimalToNumber(creditLimit),
      availableCredit: decimalToNumber(availableCredit),
    });
  }

  return result;
}

export async function listLedgerEntriesByTenant(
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
  const where: Prisma.CustomerLedgerEntryWhereInput = {
    tenantId,
    ...(params.customerId ? { customerId: params.customerId } : {}),
    ...(params.entryType ? { entryType: params.entryType } : {}),
    ...(params.dateFrom || params.dateTo
      ? {
          createdAt: {
            ...(params.dateFrom ? { gte: params.dateFrom } : {}),
            ...(params.dateTo ? { lte: params.dateTo } : {}),
          },
        }
      : {}),
    ...(params.search
      ? {
          OR: [
            { referenceNumber: { contains: params.search, mode: 'insensitive' } },
            { description: { contains: params.search, mode: 'insensitive' } },
            { customer: { businessName: { contains: params.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.customerLedgerEntry.count({ where }),
    prisma.customerLedgerEntry.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: params.skip,
      take: params.limit,
      include: {
        customer: { select: { id: true, businessName: true } },
        createdByUser: { select: { id: true, fullName: true, username: true } },
      },
    }),
  ]);

  return {
    total,
    entries: rows.map(serializeLedgerEntry),
  };
}

export async function getCustomerStatementByTenant(
  prisma: PrismaClient,
  tenantId: string,
  customerId: string,
  params: {
    dateFrom?: Date;
    dateTo?: Date;
    skip: number;
    limit: number;
  }
) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId },
  });
  if (!customer) return null;

  const wherePeriod: Prisma.CustomerLedgerEntryWhereInput = {
    tenantId,
    customerId,
    ...(params.dateFrom || params.dateTo
      ? {
          createdAt: {
            ...(params.dateFrom ? { gte: params.dateFrom } : {}),
            ...(params.dateTo ? { lte: params.dateTo } : {}),
          },
        }
      : {}),
  };

  const [summaryMap, priorAgg, periodAgg, total, entries] = await Promise.all([
    getCustomerFinancialSummaryMap(prisma, tenantId, [customer]),
    params.dateFrom
      ? prisma.customerLedgerEntry.aggregate({
          where: { tenantId, customerId, createdAt: { lt: params.dateFrom } },
          _sum: { debitAmount: true, creditAmount: true },
        })
      : Promise.resolve({ _sum: { debitAmount: null, creditAmount: null } }),
    prisma.customerLedgerEntry.aggregate({
      where: wherePeriod,
      _sum: { debitAmount: true, creditAmount: true },
    }),
    prisma.customerLedgerEntry.count({ where: wherePeriod }),
    prisma.customerLedgerEntry.findMany({
      where: wherePeriod,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: params.skip,
      take: params.limit,
      include: {
        createdByUser: { select: { id: true, fullName: true, username: true } },
      },
    }),
  ]);

  const openingForPeriod = toDecimal(priorAgg._sum.debitAmount ?? 0).minus(
    toDecimal(priorAgg._sum.creditAmount ?? 0)
  );
  const periodDebits = toDecimal(periodAgg._sum.debitAmount ?? 0);
  const periodCredits = toDecimal(periodAgg._sum.creditAmount ?? 0);
  const closingForPeriod = openingForPeriod.plus(periodDebits).minus(periodCredits);

  const summary = summaryMap.get(customer.id)!;

  return {
    customer: {
      id: customer.id,
      businessName: customer.businessName,
      contactPerson: customer.contactPerson,
      phone: customer.phone,
      email: customer.email,
      address: customer.address,
      isActive: customer.isActive,
      ...summary,
    },
    periodSummary: {
      openingBalance: decimalToNumber(openingForPeriod),
      totalDebits: decimalToNumber(periodDebits),
      totalCredits: decimalToNumber(periodCredits),
      closingBalance: decimalToNumber(closingForPeriod),
    },
    total,
    transactions: entries.map(serializeLedgerEntry),
  };
}

export async function createManualLedgerAdjustmentTransaction(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  customerId: string,
  input: LedgerAdjustmentInput
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string; business_name: string }>>`
      SELECT "id", "business_name"
      FROM "customers"
      WHERE "id" = ${customerId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const customer = locked[0];
    if (!customer) {
      throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
    }

    const amount = toDecimal(input.amount);
    const isDebit =
      input.entryType === 'DEBIT_ADJUSTMENT' ||
      (input.entryType === 'REVERSAL' && input.direction === 'DEBIT');

    const entry = await appendLedgerEntryTx(tx, {
      tenantId,
      customerId: customer.id,
      entryType: input.entryType,
      debitAmount: isDebit ? amount : 0,
      creditAmount: isDebit ? 0 : amount,
      referenceType: 'MANUAL_ADJUSTMENT',
      referenceId: input.referenceId ?? null,
      referenceNumber: input.referenceNumber ?? (isDebit ? 'DR-ADJ' : 'CR-NOTE'),
      idempotencyKey: input.idempotencyKey ? `manual_adj:${input.idempotencyKey}` : null,
      description: input.description,
      createdBy: userId,
    });

    const summaryMap = await getCustomerFinancialSummaryMap(tx, tenantId, [
      await tx.customer.findUniqueOrThrow({ where: { id: customer.id } }),
    ]);

    return {
      entry,
      customerSummary: summaryMap.get(customer.id)!,
    };
  }, { maxWait: 10000, timeout: 15000 });
}
