import { Prisma, type PrismaClient } from '@prisma/client';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';

export interface ReconciliationDiscrepancy {
  category:
    | 'ORDER_BALANCE_EQUATION'
    | 'ORDER_ALLOCATION_MISMATCH'
    | 'PAYMENT_OVER_ALLOCATION'
    | 'CUSTOMER_LEDGER_MISMATCH'
    | 'MISSING_LEDGER_POSTING';
  entityType: 'ORDER' | 'PAYMENT' | 'CUSTOMER';
  entityId: string;
  referenceNumber: string;
  expected: number;
  actual: number;
  difference: number;
  message: string;
}

export async function runFinancialReconciliation(prisma: PrismaClient, tenantId: string) {
  const [customers, orders, payments, allocations, refunds, ledgerEntries] = await Promise.all([
    prisma.customer.findMany({
      where: { tenantId },
      select: { id: true, businessName: true, openingBalance: true },
    }),
    prisma.order.findMany({
      where: { tenantId },
      select: {
        id: true,
        customerId: true,
        orderNumber: true,
        status: true,
        totalAmount: true,
        paidAmount: true,
        dueAmount: true,
      },
    }),
    prisma.payment.findMany({
      where: { tenantId },
      select: { id: true, customerId: true, paymentNumber: true, amount: true },
    }),
    prisma.paymentAllocation.findMany({
      where: { tenantId },
      select: { paymentId: true, orderId: true, entryType: true, allocatedAmount: true },
    }),
    prisma.paymentRefund.findMany({
      where: { tenantId },
      select: { id: true, customerId: true, paymentId: true, amount: true },
    }),
    prisma.customerLedgerEntry.findMany({
      where: { tenantId },
      select: {
        customerId: true,
        entryType: true,
        referenceType: true,
        referenceId: true,
        debitAmount: true,
        creditAmount: true,
      },
    }),
  ]);

  const discrepancies: ReconciliationDiscrepancy[] = [];

  // Map net allocations per order and per payment
  const orderAllocMap = new Map<string, Prisma.Decimal>();
  const paymentAllocMap = new Map<string, Prisma.Decimal>();
  for (const a of allocations) {
    const amt = toDecimal(a.allocatedAmount);
    const delta = a.entryType === 'ALLOCATION' ? amt : amt.neg();
    orderAllocMap.set(a.orderId, (orderAllocMap.get(a.orderId) ?? toDecimal(0)).plus(delta));
    paymentAllocMap.set(a.paymentId, (paymentAllocMap.get(a.paymentId) ?? toDecimal(0)).plus(delta));
  }

  const paymentRefundMap = new Map<string, Prisma.Decimal>();
  const custRefundMap = new Map<string, Prisma.Decimal>();
  for (const r of refunds) {
    const amt = toDecimal(r.amount);
    paymentRefundMap.set(r.paymentId, (paymentRefundMap.get(r.paymentId) ?? toDecimal(0)).plus(amt));
    custRefundMap.set(r.customerId, (custRefundMap.get(r.customerId) ?? toDecimal(0)).plus(amt));
  }

  // Ledger postings lookup
  const ledgerByKey = new Set<string>();
  const custLedgerNetMap = new Map<string, Prisma.Decimal>();
  const custManualAdjMap = new Map<string, Prisma.Decimal>();
  for (const l of ledgerEntries) {
    const debit = toDecimal(l.debitAmount);
    const credit = toDecimal(l.creditAmount);
    custLedgerNetMap.set(
      l.customerId,
      (custLedgerNetMap.get(l.customerId) ?? toDecimal(0)).plus(debit).minus(credit)
    );
    if (l.referenceId) {
      ledgerByKey.add(`${l.referenceType}:${l.referenceId}`);
    }
    if (l.referenceType === 'MANUAL_ADJUSTMENT') {
      custManualAdjMap.set(
        l.customerId,
        (custManualAdjMap.get(l.customerId) ?? toDecimal(0)).plus(debit).minus(credit)
      );
    }
  }

  // Check 1 & 2: Orders paid+due equation, net allocations, and ORDER ledger entries
  const custActiveOrdersTotal = new Map<string, Prisma.Decimal>();
  const custActiveOrdersDue = new Map<string, Prisma.Decimal>();
  const custActiveOrdersPaid = new Map<string, Prisma.Decimal>();

  for (const o of orders) {
    const total = toDecimal(o.totalAmount);
    const paid = toDecimal(o.paidAmount);
    const due = toDecimal(o.dueAmount);

    if (!paid.plus(due).eq(total) || paid.lt(0) || due.lt(0) || paid.gt(total)) {
      const diff = total.minus(paid.plus(due));
      discrepancies.push({
        category: 'ORDER_BALANCE_EQUATION',
        entityType: 'ORDER',
        entityId: o.id,
        referenceNumber: o.orderNumber,
        expected: decimalToNumber(total),
        actual: decimalToNumber(paid.plus(due)),
        difference: decimalToNumber(diff),
        message: `Order ${o.orderNumber} violates paid_amount + due_amount = total_amount.`,
      });
    }

    const netOrderAlloc = orderAllocMap.get(o.id) ?? toDecimal(0);
    const expectedPaid = o.status === 'CANCELLED' ? toDecimal(0) : netOrderAlloc;
    if (!paid.eq(expectedPaid)) {
      discrepancies.push({
        category: 'ORDER_ALLOCATION_MISMATCH',
        entityType: 'ORDER',
        entityId: o.id,
        referenceNumber: o.orderNumber,
        expected: decimalToNumber(expectedPaid),
        actual: decimalToNumber(paid),
        difference: decimalToNumber(expectedPaid.minus(paid)),
        message: `Order ${o.orderNumber} paidAmount (${paid.toFixed(2)}) differs from net allocations (${expectedPaid.toFixed(2)}).`,
      });
    }

    if (total.gt(0) && !ledgerByKey.has(`ORDER:${o.id}`)) {
      discrepancies.push({
        category: 'MISSING_LEDGER_POSTING',
        entityType: 'ORDER',
        entityId: o.id,
        referenceNumber: o.orderNumber,
        expected: decimalToNumber(total),
        actual: 0,
        difference: decimalToNumber(total),
        message: `Order ${o.orderNumber} is missing its ORDER_DEBIT ledger entry.`,
      });
    }

    if (o.status === 'CANCELLED' && total.gt(0) && !ledgerByKey.has(`ORDER_CANCELLATION:${o.id}`)) {
      discrepancies.push({
        category: 'MISSING_LEDGER_POSTING',
        entityType: 'ORDER',
        entityId: o.id,
        referenceNumber: o.orderNumber,
        expected: decimalToNumber(total),
        actual: 0,
        difference: decimalToNumber(total),
        message: `Cancelled order ${o.orderNumber} is missing its cancellation reversal ledger entry.`,
      });
    }

    if (o.status !== 'CANCELLED') {
      custActiveOrdersTotal.set(
        o.customerId,
        (custActiveOrdersTotal.get(o.customerId) ?? toDecimal(0)).plus(total)
      );
      custActiveOrdersDue.set(
        o.customerId,
        (custActiveOrdersDue.get(o.customerId) ?? toDecimal(0)).plus(due)
      );
      custActiveOrdersPaid.set(
        o.customerId,
        (custActiveOrdersPaid.get(o.customerId) ?? toDecimal(0)).plus(paid)
      );
    }
  }

  // Check 3: Payment allocation & refund conservation + PAYMENT ledger entries
  const custPaymentsTotal = new Map<string, Prisma.Decimal>();
  for (const p of payments) {
    const amount = toDecimal(p.amount);
    const allocated = paymentAllocMap.get(p.id) ?? toDecimal(0);
    const refunded = paymentRefundMap.get(p.id) ?? toDecimal(0);

    if (allocated.plus(refunded).gt(amount)) {
      discrepancies.push({
        category: 'PAYMENT_OVER_ALLOCATION',
        entityType: 'PAYMENT',
        entityId: p.id,
        referenceNumber: p.paymentNumber,
        expected: decimalToNumber(amount),
        actual: decimalToNumber(allocated.plus(refunded)),
        difference: decimalToNumber(amount.minus(allocated.plus(refunded))),
        message: `Payment ${p.paymentNumber} active allocations + refunds exceed payment amount.`,
      });
    }

    if (!ledgerByKey.has(`PAYMENT:${p.id}`)) {
      discrepancies.push({
        category: 'MISSING_LEDGER_POSTING',
        entityType: 'PAYMENT',
        entityId: p.id,
        referenceNumber: p.paymentNumber,
        expected: decimalToNumber(amount),
        actual: 0,
        difference: decimalToNumber(amount),
        message: `Payment ${p.paymentNumber} is missing its PAYMENT_CREDIT ledger entry.`,
      });
    }

    custPaymentsTotal.set(
      p.customerId,
      (custPaymentsTotal.get(p.customerId) ?? toDecimal(0)).plus(amount)
    );
  }

  // Check 4: Customer ledger vs subledgers (opening + activeOrdersDue - unallocated + manualAdj)
  for (const c of customers) {
    const opening = toDecimal(c.openingBalance);
    if (opening.gt(0) && !ledgerByKey.has(`CUSTOMER_OPENING:${c.id}`)) {
      discrepancies.push({
        category: 'MISSING_LEDGER_POSTING',
        entityType: 'CUSTOMER',
        entityId: c.id,
        referenceNumber: c.businessName,
        expected: decimalToNumber(opening),
        actual: 0,
        difference: decimalToNumber(opening),
        message: `Customer '${c.businessName}' opening balance is missing its OPENING_BALANCE ledger entry.`,
      });
    }

    const activeTotal = custActiveOrdersTotal.get(c.id) ?? toDecimal(0);
    const activeDue = custActiveOrdersDue.get(c.id) ?? toDecimal(0);
    const activePaid = custActiveOrdersPaid.get(c.id) ?? toDecimal(0);
    const grossPay = custPaymentsTotal.get(c.id) ?? toDecimal(0);
    const refundedPay = custRefundMap.get(c.id) ?? toDecimal(0);
    const netPay = grossPay.minus(refundedPay);
    const unallocatedPool = netPay.minus(activePaid);
    const manualAdj = custManualAdjMap.get(c.id) ?? toDecimal(0);

    const expectedFromOrders = opening.plus(activeTotal).minus(netPay).plus(manualAdj);
    const expectedFromDue = opening.plus(activeDue).minus(unallocatedPool).plus(manualAdj);
    const actualLedgerNet = custLedgerNetMap.get(c.id) ?? toDecimal(0);

    if (!actualLedgerNet.eq(expectedFromOrders) || !actualLedgerNet.eq(expectedFromDue)) {
      const target = expectedFromDue;
      discrepancies.push({
        category: 'CUSTOMER_LEDGER_MISMATCH',
        entityType: 'CUSTOMER',
        entityId: c.id,
        referenceNumber: c.businessName,
        expected: decimalToNumber(target),
        actual: decimalToNumber(actualLedgerNet),
        difference: decimalToNumber(target.minus(actualLedgerNet)),
        message: `Ledger balance (${actualLedgerNet.toFixed(2)}) diverges from reconciled order/payment balance (${target.toFixed(2)}).`,
      });
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    isHealthy: discrepancies.length === 0,
    checkedCounts: {
      customers: customers.length,
      orders: orders.length,
      payments: payments.length,
      allocations: allocations.length,
      refunds: refunds.length,
      ledgerEntries: ledgerEntries.length,
    },
    discrepancyCount: discrepancies.length,
    discrepancies,
  };
}
