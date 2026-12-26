import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
  type PrismaClient,
} from '@prisma/client';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';
import type { AllocatePaymentInput, RecordPaymentInput } from '../validators/payment.validators.js';
import { appendLedgerEntryTx, computeCurrentLedgerBalanceTx } from './ledger.repository.js';

interface LockedOrderForPaymentRow {
  id: string;
  customer_id: string;
  order_number: string;
  status: string;
  total_amount: Prisma.Decimal;
  paid_amount: Prisma.Decimal;
  due_amount: Prisma.Decimal;
}

function computeAllocationStatus(
  netAllocated: Prisma.Decimal,
  refunded: Prisma.Decimal,
  unallocated: Prisma.Decimal
): 'ALLOCATED' | 'PARTIALLY_ALLOCATED' | 'UNALLOCATED' | 'REFUNDED' {
  if (refunded.gt(0) && netAllocated.eq(0) && unallocated.eq(0)) return 'REFUNDED';
  if (netAllocated.eq(0)) return 'UNALLOCATED';
  if (unallocated.gt(0)) return 'PARTIALLY_ALLOCATED';
  return 'ALLOCATED';
}

export function deriveOrderPaymentStatus(
  paidAmount: Prisma.Decimal,
  dueAmount: Prisma.Decimal
): PaymentStatus {
  if (dueAmount.eq(0)) return 'PAID';
  if (paidAmount.gt(0)) return 'PARTIALLY_PAID';
  return 'UNPAID';
}

export async function recordPaymentTransaction(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: RecordPaymentInput
) {
  const paymentAmount = toDecimal(input.amount);

  return prisma.$transaction(async (tx) => {
    // 1. Canonical lock order: customer first
    const lockedCustomers = await tx.$queryRaw<
      Array<{ id: string; business_name: string }>
    >`
      SELECT "id", "business_name"
      FROM "customers"
      WHERE "id" = ${input.customerId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const customer = lockedCustomers[0];
    if (!customer) {
      throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
    }

    // 2. Duplicate payment idempotency guard
    if (input.idempotencyKey) {
      const existingPayment = await tx.payment.findFirst({
        where: { tenantId, idempotencyKey: input.idempotencyKey },
        select: { id: true, paymentNumber: true },
      });
      if (existingPayment) {
        throw new ConflictError(
          `Duplicate payment submission blocked (already recorded as ${existingPayment.paymentNumber}).`,
          'DUPLICATE_PAYMENT'
        );
      }
    }

    // 3. Reconciled customer ledger check for regular vs advance payments
    const currentLedgerBalance = await computeCurrentLedgerBalanceTx(tx, tenantId, customer.id);
    const currentOutstanding = currentLedgerBalance.gt(0) ? currentLedgerBalance : toDecimal(0);

    if (!input.isAdvancePayment && paymentAmount.gt(currentOutstanding)) {
      throw new BadRequestError(
        `Payment ₹${paymentAmount.toFixed(2)} exceeds current outstanding ₹${currentOutstanding.toFixed(2)}. Enable Advance Payment to record excess customer credit.`,
        'PAYMENT_EXCEEDS_OUTSTANDING'
      );
    }

    // 4. Resolve & lock order allocations cleanly
    const resolvedAllocations: Array<{
      order: LockedOrderForPaymentRow;
      allocAmount: Prisma.Decimal;
    }> = [];

    if (input.allocationMode === 'UNALLOCATED') {
      if (input.allocations.length > 0) {
        throw new BadRequestError(
          'Cannot pass specific order allocations when allocationMode is UNALLOCATED.',
          'INVALID_ALLOCATION_MODE'
        );
      }
    } else if (input.allocationMode === 'FIFO') {
      const openOrders = await tx.$queryRaw<LockedOrderForPaymentRow[]>`
        SELECT "id", "customer_id", "order_number", "status", "total_amount", "paid_amount", "due_amount"
        FROM "orders"
        WHERE "tenant_id" = ${tenantId}::uuid
          AND "customer_id" = ${customer.id}::uuid
          AND "status" <> 'CANCELLED'::"OrderStatus"
          AND "due_amount" > 0
        ORDER BY "created_at" ASC, "id" ASC
        FOR UPDATE
      `;

      let remaining = paymentAmount;
      for (const ord of openOrders) {
        if (remaining.lte(0)) break;
        const orderDue = toDecimal(ord.due_amount);
        if (orderDue.lte(0)) continue;
        const applyAmt = remaining.lt(orderDue) ? remaining : orderDue;
        resolvedAllocations.push({ order: ord, allocAmount: applyAmt });
        remaining = remaining.minus(applyAmt);
      }
    } else if (input.allocations.length > 0) {
      let requestedTotal = toDecimal(0);
      for (const line of input.allocations) {
        requestedTotal = requestedTotal.plus(toDecimal(line.amount));
      }
      if (requestedTotal.gt(paymentAmount)) {
        throw new BadRequestError(
          `Allocated total ₹${requestedTotal.toFixed(2)} cannot exceed payment amount ₹${paymentAmount.toFixed(2)}.`,
          'OVER_ALLOCATION'
        );
      }

      const sortedOrderIds = Array.from(new Set(input.allocations.map((a) => a.orderId))).sort();
      const lockedOrders = await tx.$queryRaw<LockedOrderForPaymentRow[]>`
        SELECT "id", "customer_id", "order_number", "status", "total_amount", "paid_amount", "due_amount"
        FROM "orders"
        WHERE "tenant_id" = ${tenantId}::uuid
          AND "id" = ANY(${sortedOrderIds}::uuid[])
        ORDER BY "id" ASC
        FOR UPDATE
      `;

      const orderMap = new Map(lockedOrders.map((o) => [o.id, o]));
      if (orderMap.size !== sortedOrderIds.length) {
        throw new NotFoundError('One or more selected orders do not exist in your workspace.', 'ORDER_NOT_FOUND');
      }

      for (const line of input.allocations) {
        const order = orderMap.get(line.orderId)!;
        if (order.customer_id !== customer.id) {
          throw new BadRequestError(
            `Order ${order.order_number} does not belong to customer '${customer.business_name}'.`,
            'ORDER_CUSTOMER_MISMATCH'
          );
        }
        if (order.status === 'CANCELLED') {
          throw new BadRequestError(
            `Order ${order.order_number} is cancelled and cannot receive payment allocations.`,
            'ORDER_CANCELLED'
          );
        }
        const allocAmount = toDecimal(line.amount);
        const orderDue = toDecimal(order.due_amount);
        if (allocAmount.gt(orderDue)) {
          throw new BadRequestError(
            `Allocation ₹${allocAmount.toFixed(2)} exceeds due amount ₹${orderDue.toFixed(2)} for order ${order.order_number}.`,
            'ALLOCATION_EXCEEDS_DUE'
          );
        }
        resolvedAllocations.push({ order, allocAmount });
      }
    }

    // 5. Generate tenant-scoped sequential payment number atomically
    const seqRows = await tx.$queryRaw<Array<{ pay_seq: number }>>`
      UPDATE "tenants"
      SET "next_payment_seq" = "next_payment_seq" + 1
      WHERE "id" = ${tenantId}::uuid
      RETURNING ("next_payment_seq" - 1) AS "pay_seq"
    `;
    const paymentNumber = `PAY-${String(seqRows[0].pay_seq).padStart(5, '0')}`;

    const parsedDate = input.paymentDate ? new Date(input.paymentDate) : new Date();

    const payment = await tx.payment.create({
      data: {
        tenantId,
        customerId: customer.id,
        paymentNumber,
        amount: paymentAmount,
        paymentMethod: input.paymentMethod,
        paymentReference: input.paymentReference ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        isAdvancePayment: input.isAdvancePayment,
        notes: input.notes ?? null,
        recordedBy: userId,
        paymentDate: parsedDate,
      },
    });

    // 6. Append immutable PAYMENT_CREDIT entry to customer ledger
    await appendLedgerEntryTx(tx, {
      tenantId,
      customerId: customer.id,
      entryType: 'PAYMENT_CREDIT',
      debitAmount: 0,
      creditAmount: paymentAmount,
      referenceType: 'PAYMENT',
      referenceId: payment.id,
      referenceNumber: paymentNumber,
      idempotencyKey: `payment_credit:${payment.id}`,
      description: `${input.paymentMethod.replace(/_/g, ' ')} payment ${paymentNumber}${input.paymentReference ? ` (Ref: ${input.paymentReference})` : ''}`,
      createdBy: userId,
    });

    // 7. Create PaymentAllocations and synchronize Order paidAmount / dueAmount / paymentStatus
    for (const item of resolvedAllocations) {
      await tx.paymentAllocation.create({
        data: {
          tenantId,
          paymentId: payment.id,
          orderId: item.order.id,
          entryType: 'ALLOCATION',
          allocatedAmount: item.allocAmount,
          notes: `Allocated from ${paymentNumber}`,
          createdBy: userId,
        },
      });

      const totalAmount = toDecimal(item.order.total_amount);
      const nextPaid = toDecimal(item.order.paid_amount).plus(item.allocAmount);
      const nextDue = totalAmount.minus(nextPaid);
      const nextStatus = deriveOrderPaymentStatus(nextPaid, nextDue);

      await tx.order.update({
        where: { id: item.order.id },
        data: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus,
        },
      });
    }

    const detail = await findPaymentDetailByIdAndTenant(tx, payment.id, tenantId);
    return detail!;
  }, { maxWait: 10000, timeout: 15000 });
}

export async function allocateExistingPaymentTransaction(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  paymentId: string,
  input: AllocatePaymentInput
) {
  const preLookup = await prisma.payment.findFirst({
    where: { id: paymentId, tenantId },
    select: { id: true, customerId: true },
  });
  if (!preLookup) {
    throw new NotFoundError('Payment not found in your workspace.', 'PAYMENT_NOT_FOUND');
  }

  return prisma.$transaction(async (tx) => {
    // Canonical lock order: customer -> orders -> payment
    const lockedCustomers = await tx.$queryRaw<Array<{ id: string; business_name: string }>>`
      SELECT "id", "business_name"
      FROM "customers"
      WHERE "id" = ${preLookup.customerId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const customer = lockedCustomers[0];
    if (!customer) {
      throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
    }

    const sortedOrderIds = Array.from(new Set(input.allocations.map((a) => a.orderId))).sort();
    const lockedOrders = await tx.$queryRaw<LockedOrderForPaymentRow[]>`
      SELECT "id", "customer_id", "order_number", "status", "total_amount", "paid_amount", "due_amount"
      FROM "orders"
      WHERE "tenant_id" = ${tenantId}::uuid
        AND "id" = ANY(${sortedOrderIds}::uuid[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    const lockedPayments = await tx.$queryRaw<
      Array<{ id: string; customer_id: string; payment_number: string; amount: Prisma.Decimal }>
    >`
      SELECT "id", "customer_id", "payment_number", "amount"
      FROM "payments"
      WHERE "id" = ${paymentId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const payment = lockedPayments[0];
    if (!payment || payment.customer_id !== customer.id) {
      throw new NotFoundError('Payment not found in your workspace.', 'PAYMENT_NOT_FOUND');
    }

    const [allocRows, refundAgg] = await Promise.all([
      tx.paymentAllocation.findMany({
        where: { tenantId, paymentId: payment.id },
        select: { entryType: true, allocatedAmount: true },
      }),
      tx.paymentRefund.aggregate({
        where: { tenantId, paymentId: payment.id },
        _sum: { amount: true },
      }),
    ]);

    let netAllocated = toDecimal(0);
    for (const row of allocRows) {
      const amt = toDecimal(row.allocatedAmount);
      netAllocated = row.entryType === 'ALLOCATION' ? netAllocated.plus(amt) : netAllocated.minus(amt);
    }
    const refunded = toDecimal(refundAgg._sum.amount ?? 0);
    const availableUnallocated = toDecimal(payment.amount).minus(netAllocated).minus(refunded);

    let requestedTotal = toDecimal(0);
    for (const line of input.allocations) {
      requestedTotal = requestedTotal.plus(toDecimal(line.amount));
    }
    if (requestedTotal.gt(availableUnallocated)) {
      throw new BadRequestError(
        `Requested allocation ₹${requestedTotal.toFixed(2)} exceeds unallocated credit ₹${availableUnallocated.toFixed(2)}.`,
        'INSUFFICIENT_UNALLOCATED_CREDIT'
      );
    }

    const orderMap = new Map(lockedOrders.map((o) => [o.id, o]));
    if (orderMap.size !== sortedOrderIds.length) {
      throw new NotFoundError('One or more selected orders do not exist in your workspace.', 'ORDER_NOT_FOUND');
    }

    for (const line of input.allocations) {
      const order = orderMap.get(line.orderId)!;
      if (order.customer_id !== customer.id) {
        throw new BadRequestError(
          `Order ${order.order_number} does not belong to customer '${customer.business_name}'.`,
          'ORDER_CUSTOMER_MISMATCH'
        );
      }
      if (order.status === 'CANCELLED') {
        throw new BadRequestError(
          `Order ${order.order_number} is cancelled and cannot receive allocations.`,
          'ORDER_CANCELLED'
        );
      }
      const allocAmount = toDecimal(line.amount);
      const orderDue = toDecimal(order.due_amount);
      if (allocAmount.gt(orderDue)) {
        throw new BadRequestError(
          `Allocation ₹${allocAmount.toFixed(2)} exceeds due amount ₹${orderDue.toFixed(2)} for ${order.order_number}.`,
          'ALLOCATION_EXCEEDS_DUE'
        );
      }

      await tx.paymentAllocation.create({
        data: {
          tenantId,
          paymentId: payment.id,
          orderId: order.id,
          entryType: 'ALLOCATION',
          allocatedAmount: allocAmount,
          notes: `Allocated from unallocated credit on ${payment.payment_number}`,
          createdBy: userId,
        },
      });

      const totalAmount = toDecimal(order.total_amount);
      const nextPaid = toDecimal(order.paid_amount).plus(allocAmount);
      const nextDue = totalAmount.minus(nextPaid);
      const nextStatus = deriveOrderPaymentStatus(nextPaid, nextDue);

      await tx.order.update({
        where: { id: order.id },
        data: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus,
        },
      });
    }

    const detail = await findPaymentDetailByIdAndTenant(tx, payment.id, tenantId);
    return detail!;
  }, { maxWait: 10000, timeout: 15000 });
}

export async function listPaymentsByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    customerId?: string;
    paymentMethod?: PaymentMethod;
    search?: string;
    dateFrom?: Date;
    dateTo?: Date;
    skip: number;
    limit: number;
  }
) {
  const where: Prisma.PaymentWhereInput = {
    tenantId,
    ...(params.customerId ? { customerId: params.customerId } : {}),
    ...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
    ...(params.dateFrom || params.dateTo
      ? {
          paymentDate: {
            ...(params.dateFrom ? { gte: params.dateFrom } : {}),
            ...(params.dateTo ? { lte: params.dateTo } : {}),
          },
        }
      : {}),
    ...(params.search
      ? {
          OR: [
            { paymentNumber: { contains: params.search, mode: 'insensitive' } },
            { paymentReference: { contains: params.search, mode: 'insensitive' } },
            { customer: { businessName: { contains: params.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      skip: params.skip,
      take: params.limit,
      include: {
        customer: { select: { id: true, businessName: true, phone: true } },
        recordedByUser: { select: { id: true, fullName: true, username: true } },
        allocations: { select: { entryType: true, allocatedAmount: true } },
        refunds: { select: { amount: true } },
      },
    }),
  ]);

  return {
    total,
    payments: rows.map((p) => {
      const amount = toDecimal(p.amount);
      let netAllocated = toDecimal(0);
      for (const a of p.allocations) {
        const amt = toDecimal(a.allocatedAmount);
        netAllocated = a.entryType === 'ALLOCATION' ? netAllocated.plus(amt) : netAllocated.minus(amt);
      }
      if (netAllocated.lt(0)) netAllocated = toDecimal(0);

      let refunded = toDecimal(0);
      for (const r of p.refunds) {
        refunded = refunded.plus(toDecimal(r.amount));
      }
      const unallocatedRaw = amount.minus(netAllocated).minus(refunded);
      const unallocatedAmount = unallocatedRaw.gt(0) ? unallocatedRaw : toDecimal(0);

      return {
        id: p.id,
        tenantId: p.tenantId,
        customerId: p.customerId,
        paymentNumber: p.paymentNumber,
        amount: decimalToNumber(amount),
        allocatedAmount: decimalToNumber(netAllocated),
        refundedAmount: decimalToNumber(refunded),
        unallocatedAmount: decimalToNumber(unallocatedAmount),
        allocationStatus: computeAllocationStatus(netAllocated, refunded, unallocatedAmount),
        paymentMethod: p.paymentMethod,
        paymentReference: p.paymentReference,
        isAdvancePayment: p.isAdvancePayment,
        notes: p.notes,
        paymentDate: p.paymentDate,
        createdAt: p.createdAt,
        customer: p.customer,
        recordedBy: p.recordedByUser,
      };
    }),
  };
}

export async function findPaymentDetailByIdAndTenant(
  db: PrismaClient | Prisma.TransactionClient,
  paymentId: string,
  tenantId: string
) {
  const payment = await db.payment.findFirst({
    where: { id: paymentId, tenantId },
    include: {
      customer: {
        select: {
          id: true,
          businessName: true,
          contactPerson: true,
          phone: true,
          creditLimit: true,
        },
      },
      recordedByUser: { select: { id: true, fullName: true, username: true } },
      allocations: {
        orderBy: { createdAt: 'asc' },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
              dueAmount: true,
              paymentStatus: true,
              createdAt: true,
            },
          },
          createdByUser: { select: { id: true, fullName: true, username: true } },
        },
      },
      refunds: {
        orderBy: { createdAt: 'asc' },
        include: {
          order: { select: { id: true, orderNumber: true } },
          createdByUser: { select: { id: true, fullName: true, username: true } },
        },
      },
    },
  });

  if (!payment) return null;

  const amount = toDecimal(payment.amount);
  let netAllocated = toDecimal(0);
  for (const a of payment.allocations) {
    const amt = toDecimal(a.allocatedAmount);
    netAllocated = a.entryType === 'ALLOCATION' ? netAllocated.plus(amt) : netAllocated.minus(amt);
  }
  if (netAllocated.lt(0)) netAllocated = toDecimal(0);

  let refunded = toDecimal(0);
  for (const r of payment.refunds) {
    refunded = refunded.plus(toDecimal(r.amount));
  }
  const unallocatedRaw = amount.minus(netAllocated).minus(refunded);
  const unallocatedAmount = unallocatedRaw.gt(0) ? unallocatedRaw : toDecimal(0);

  return {
    id: payment.id,
    tenantId: payment.tenantId,
    customerId: payment.customerId,
    paymentNumber: payment.paymentNumber,
    amount: decimalToNumber(amount),
    allocatedAmount: decimalToNumber(netAllocated),
    refundedAmount: decimalToNumber(refunded),
    unallocatedAmount: decimalToNumber(unallocatedAmount),
    allocationStatus: computeAllocationStatus(netAllocated, refunded, unallocatedAmount),
    paymentMethod: payment.paymentMethod,
    paymentReference: payment.paymentReference,
    idempotencyKey: payment.idempotencyKey,
    isAdvancePayment: payment.isAdvancePayment,
    notes: payment.notes,
    paymentDate: payment.paymentDate,
    createdAt: payment.createdAt,
    customer: {
      ...payment.customer,
      creditLimit: decimalToNumber(payment.customer.creditLimit),
    },
    recordedBy: payment.recordedByUser,
    allocations: payment.allocations.map((a) => ({
      id: a.id,
      entryType: a.entryType,
      allocatedAmount: decimalToNumber(a.allocatedAmount),
      reversedAllocationId: a.reversedAllocationId,
      notes: a.notes,
      createdAt: a.createdAt,
      createdBy: a.createdByUser,
      order: {
        id: a.order.id,
        orderNumber: a.order.orderNumber,
        status: a.order.status,
        totalAmount: decimalToNumber(a.order.totalAmount),
        paidAmount: decimalToNumber(a.order.paidAmount),
        dueAmount: decimalToNumber(a.order.dueAmount),
        paymentStatus: a.order.paymentStatus,
        createdAt: a.order.createdAt,
      },
    })),
    refunds: payment.refunds.map((r) => ({
      id: r.id,
      amount: decimalToNumber(r.amount),
      refundMethod: r.refundMethod,
      refundReference: r.refundReference,
      reason: r.reason,
      createdAt: r.createdAt,
      createdBy: r.createdByUser,
      order: r.order,
    })),
  };
}
