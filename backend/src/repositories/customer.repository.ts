import { Prisma, type PrismaClient } from '@prisma/client';
import { BadRequestError } from '../utils/errors.js';
import type {
  CreateCustomerInput,
  UpdateCustomerInput,
} from '../validators/customer.validators.js';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';
import {
  appendLedgerEntryTx,
  getCustomerFinancialSummaryMap,
  serializeLedgerEntry,
  type CustomerFinancialSummary,
} from './ledger.repository.js';

export interface CustomerListParams {
  search?: string;
  status?: 'all' | 'active' | 'inactive';
  sortBy?: 'businessName' | 'creditLimit' | 'createdAt';
  sortDir?: 'asc' | 'desc';
  skip: number;
  limit: number;
}

function serializeCustomer(
  row: {
    id: string;
    tenantId: string;
    businessName: string;
    contactPerson: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    creditLimit: Prisma.Decimal;
    openingBalance: Prisma.Decimal;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  summary: CustomerFinancialSummary
) {
  return {
    id: row.id,
    tenantId: row.tenantId,
    businessName: row.businessName,
    contactPerson: row.contactPerson,
    phone: row.phone,
    email: row.email,
    address: row.address,
    city: row.city,
    state: row.state,
    postalCode: row.postalCode,
    creditLimit: summary.creditLimit,
    openingBalance: summary.openingBalance,
    totalOrders: summary.totalOrders,
    totalPayments: summary.totalPayments,
    unallocatedCredit: summary.unallocatedCredit,
    advanceCredit: summary.advanceCredit,
    overdueAmount: summary.overdueAmount,
    outstandingBalance: summary.outstandingBalance,
    netLedgerBalance: summary.netLedgerBalance,
    availableCredit: summary.availableCredit,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listCustomersByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: CustomerListParams
) {
  const where: Prisma.CustomerWhereInput = {
    tenantId,
    ...(params.status === 'active'
      ? { isActive: true }
      : params.status === 'inactive'
        ? { isActive: false }
        : {}),
    ...(params.search
      ? {
          OR: [
            { businessName: { contains: params.search, mode: 'insensitive' } },
            { contactPerson: { contains: params.search, mode: 'insensitive' } },
            { phone: { contains: params.search, mode: 'insensitive' } },
            { email: { contains: params.search, mode: 'insensitive' } },
            { city: { contains: params.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const orderByField = params.sortBy ?? 'businessName';
  const orderDir = params.sortDir ?? 'asc';

  const [total, rows] = await prisma.$transaction([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: { [orderByField]: orderDir },
      skip: params.skip,
      take: params.limit,
    }),
  ]);

  const summaryMap = await getCustomerFinancialSummaryMap(prisma, tenantId, rows);

  return {
    total,
    customers: rows.map((row) => serializeCustomer(row, summaryMap.get(row.id)!)),
  };
}

export async function findCustomerDetailByIdAndTenant(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string
) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId },
  });
  if (!customer) return null;

  const [summaryMap, orders, recentLedgerEntries] = await Promise.all([
    getCustomerFinancialSummaryMap(prisma, tenantId, [customer]),
    prisma.order.findMany({
      where: { tenantId, customerId },
      orderBy: { createdAt: 'desc' },
      take: 25,
      include: {
        delivery: {
          select: {
            id: true,
            deliveryNumber: true,
            deliveryStatus: true,
            scheduledAt: true,
            dispatchedAt: true,
            deliveredAt: true,
            failedAt: true,
            assignedStaff: {
              select: { id: true, fullName: true, staffTitle: true },
            },
          },
        },
      },
    }),
    prisma.customerLedgerEntry.findMany({
      where: { tenantId, customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
      include: {
        createdByUser: { select: { id: true, fullName: true, username: true } },
      },
    }),
  ]);

  const summary = summaryMap.get(customer.id)!;
  const base = serializeCustomer(customer, summary);

  return {
    ...base,
    orders: orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      totalAmount: decimalToNumber(o.totalAmount),
      paidAmount: decimalToNumber(o.paidAmount),
      dueAmount: decimalToNumber(o.dueAmount),
      paymentStatus: o.paymentStatus,
      dueDate: o.dueDate,
      createdAt: o.createdAt,
      delivery: o.delivery
        ? {
            id: o.delivery.id,
            deliveryNumber: o.delivery.deliveryNumber,
            deliveryStatus: o.delivery.deliveryStatus,
            scheduledAt: o.delivery.scheduledAt,
            dispatchedAt: o.delivery.dispatchedAt,
            deliveredAt: o.delivery.deliveredAt,
            failedAt: o.delivery.failedAt,
            assignedStaff: o.delivery.assignedStaff,
          }
        : null,
    })),
    ledgerStructure: {
      phase: 'PHASE_3_ACTIVE',
      openingBalance: summary.openingBalance,
      activeOrdersDue: summary.activeOrdersDue,
      unallocatedCredit: summary.unallocatedCredit,
      advanceCredit: summary.advanceCredit,
      outstandingBalance: summary.outstandingBalance,
      ledgerEntriesCount: recentLedgerEntries.length,
      recentEntries: recentLedgerEntries.map(serializeLedgerEntry),
      note: 'Reconciled live from immutable customer_ledger_entries.',
    },
  };
}

export async function createCustomerRecord(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: CreateCustomerInput
) {
  return prisma.$transaction(async (tx) => {
    const opening = toDecimal(input.openingBalance);
    const row = await tx.customer.create({
      data: {
        tenantId,
        businessName: input.businessName,
        contactPerson: input.contactPerson ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        postalCode: input.postalCode ?? null,
        creditLimit: toDecimal(input.creditLimit),
        openingBalance: opening,
        isActive: input.isActive,
      },
    });

    if (opening.gt(0)) {
      await appendLedgerEntryTx(tx, {
        tenantId,
        customerId: row.id,
        entryType: 'OPENING_BALANCE',
        debitAmount: opening,
        creditAmount: 0,
        referenceType: 'CUSTOMER_OPENING',
        referenceId: row.id,
        referenceNumber: 'OPENING',
        idempotencyKey: `opening_balance:${row.id}`,
        description: `Opening balance recorded for ${row.businessName}`,
        createdBy: userId,
      });
    }

    const summaryMap = await getCustomerFinancialSummaryMap(tx, tenantId, [row]);
    return serializeCustomer(row, summaryMap.get(row.id)!);
  }, { maxWait: 10000, timeout: 15000 });
}

export async function updateCustomerRecord(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string,
  userId: string,
  input: UpdateCustomerInput
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "customers"
      WHERE "id" = ${customerId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    if (!locked[0]) return null;

    const existing = await tx.customer.findUniqueOrThrow({
      where: { id: locked[0].id },
    });

    let shouldCreateOpeningLedger = false;
    if (input.openingBalance !== undefined) {
      const nextOpening = toDecimal(input.openingBalance);
      if (!nextOpening.equals(toDecimal(existing.openingBalance))) {
        const ledgerCount = await tx.customerLedgerEntry.count({
          where: { tenantId, customerId: existing.id },
        });
        if (ledgerCount > 0) {
          throw new BadRequestError(
            'Opening balance cannot be overwritten once customer ledger entries exist. Use a Debit Adjustment or Credit Note instead.',
            'OPENING_BALANCE_LOCKED'
          );
        }
        if (nextOpening.gt(0)) {
          shouldCreateOpeningLedger = true;
        }
      }
    }

    const updated = await tx.customer.update({
      where: { id: existing.id },
      data: {
        businessName: input.businessName,
        contactPerson: input.contactPerson ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        postalCode: input.postalCode ?? null,
        creditLimit: toDecimal(input.creditLimit),
        ...(input.openingBalance !== undefined
          ? { openingBalance: toDecimal(input.openingBalance) }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    if (shouldCreateOpeningLedger) {
      await appendLedgerEntryTx(tx, {
        tenantId,
        customerId: updated.id,
        entryType: 'OPENING_BALANCE',
        debitAmount: updated.openingBalance,
        creditAmount: 0,
        referenceType: 'CUSTOMER_OPENING',
        referenceId: updated.id,
        referenceNumber: 'OPENING',
        idempotencyKey: `opening_balance:${updated.id}`,
        description: `Opening balance recorded for ${updated.businessName}`,
        createdBy: userId,
      });
    }

    const summaryMap = await getCustomerFinancialSummaryMap(tx, tenantId, [updated]);
    return serializeCustomer(updated, summaryMap.get(updated.id)!);
  }, { maxWait: 10000, timeout: 15000 });
}

export async function setCustomerActiveStatus(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string,
  isActive: boolean
) {
  const existing = await prisma.customer.findFirst({
    where: { id: customerId, tenantId },
  });
  if (!existing) return null;

  const updated = await prisma.customer.update({
    where: { id: existing.id },
    data: { isActive },
  });

  const summaryMap = await getCustomerFinancialSummaryMap(prisma, tenantId, [updated]);
  return serializeCustomer(updated, summaryMap.get(updated.id)!);
}

export async function deleteCustomerIfSafe(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findFirst({
      where: { id: customerId, tenantId },
      include: { _count: { select: { orders: true, payments: true, ledgerEntries: true } } },
    });

    if (!existing) return { kind: 'NOT_FOUND' as const };
    if (existing._count.orders > 0) {
      return {
        kind: 'HAS_ORDERS' as const,
        orderCount: existing._count.orders,
      };
    }
    if (existing._count.payments > 0 || existing._count.ledgerEntries > 0) {
      return { kind: 'HAS_FINANCIAL_HISTORY' as const };
    }

    await tx.customer.delete({ where: { id: existing.id } });
    return { kind: 'DELETED' as const };
  });
}
