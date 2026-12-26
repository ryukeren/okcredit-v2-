import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';

const testDbUrl = process.env.TEST_DATABASE_URL;
if (!testDbUrl || !testDbUrl.includes('okcredit_v2_test')) {
  throw new Error('TEST_DATABASE_URL must point to okcredit_v2_test');
}

const prisma = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
const app = createApp({ prisma, disableRateLimit: true });

async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "payment_refunds", "payment_allocations", "payments", "customer_ledger_entries", "deliveries", "order_items", "orders", "stock_movements", "products", "customers", "sessions", "staff_invitations", "users", "tenants" RESTART IDENTITY CASCADE;'
  );
}

function cookieFrom(res: request.Response): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith('okcredit_sid='));
  if (!found) throw new Error('Missing session cookie');
  return found.split(';')[0];
}

async function registerOwner(suffix: string) {
  const res = await request(app).post('/api/v1/auth/register-owner').send({
    fullName: `Owner ${suffix}`,
    businessName: `Wholesale ${suffix}`,
    username: `owner.${suffix.toLowerCase()}`,
    password: 'StrongPassword!123',
    confirmPassword: 'StrongPassword!123',
  });
  return {
    tenantId: res.body.data.tenant.id as string,
    userId: res.body.data.user.id as string,
    cookie: cookieFrom(res),
    csrf: res.body.data.csrfToken as string,
  };
}

describe('OkCredit v2 Phase 3 — Immutable Ledger, Payments, Order Sync & Cancellations', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await resetDb();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('creates opening balance ledger, enforces DB immutability, and posts adjustments/reversals', async () => {
    const owner = await registerOwner('LedgerA');

    // Create customer with opening balance 1500
    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        businessName: 'Shree Ganesh Mart',
        creditLimit: 20000,
        openingBalance: 1500,
      });
    expect(custRes.status).toBe(201);
    const custId = custRes.body.data.customer.id as string;
    expect(custRes.body.data.customer.outstandingBalance).toBe(1500);

    // Editing opening balance after ledger activation must fail
    const overwriteOpening = await request(app)
      .patch(`/api/v1/customers/${custId}`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        businessName: 'Shree Ganesh Mart',
        creditLimit: 20000,
        openingBalance: 900,
      });
    expect(overwriteOpening.status).toBe(400);
    expect(overwriteOpening.body.error.code).toBe('OPENING_BALANCE_LOCKED');

    // Post DEBIT_ADJUSTMENT (+250) and CREDIT_NOTE (-150) and REVERSAL (-100)
    const debitAdj = await request(app)
      .post(`/api/v1/ledger/customers/${custId}/adjustments`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        entryType: 'DEBIT_ADJUSTMENT',
        amount: 250,
        description: 'Previous cheque return charge',
        referenceNumber: 'ADJ-01',
      });
    expect(debitAdj.status).toBe(201);
    expect(debitAdj.body.data.entry.balanceAfter).toBe(1750);

    const creditNote = await request(app)
      .post(`/api/v1/ledger/customers/${custId}/adjustments`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        entryType: 'CREDIT_NOTE',
        amount: 150,
        description: 'Volume rebate',
        referenceNumber: 'CN-01',
      });
    expect(creditNote.status).toBe(201);
    expect(creditNote.body.data.entry.balanceAfter).toBe(1600);

    const revEntry = await request(app)
      .post(`/api/v1/ledger/customers/${custId}/adjustments`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        entryType: 'REVERSAL',
        direction: 'CREDIT',
        amount: 100,
        description: 'Fee waiver reversal',
      });
    expect(revEntry.status).toBe(201);
    expect(revEntry.body.data.entry.balanceAfter).toBe(1500);

    // Check chronological statement
    const stmtRes = await request(app)
      .get(`/api/v1/ledger/customers/${custId}/statement`)
      .set('Cookie', owner.cookie);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.data.transactions).toHaveLength(4);
    expect(stmtRes.body.data.transactions[0].entryType).toBe('OPENING_BALANCE');
    expect(stmtRes.body.data.periodSummary.closingBalance).toBe(1500);

    // Verify PostgreSQL immutability trigger prevents SQL UPDATE/DELETE on ledger rows
    const ledgerRowId = stmtRes.body.data.transactions[0].id as string;
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "customer_ledger_entries" SET "debit_amount" = 999 WHERE "id" = '${ledgerRowId}'::uuid;`
      )
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "customer_ledger_entries" WHERE "id" = '${ledgerRowId}'::uuid;`
      )
    ).rejects.toThrow(/immutable/i);
  });

  it('handles full, partial, multi-order FIFO/manual allocations, advance unallocated credit, over-allocation, and idempotency', async () => {
    const owner = await registerOwner('PayA');

    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ businessName: 'Bazaar Retailers', creditLimit: 50000, openingBalance: 0 });
    const custId = custRes.body.data.customer.id as string;

    const prodRes = await request(app)
      .post('/api/v1/products')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        sku: 'DAL-1KG',
        name: 'Toor Dal',
        unit: 'bag',
        sellingPrice: 1000,
        costPrice: 800,
        initialStock: 50,
      });
    const prodId = prodRes.body.data.product.id as string;

    // Create 2 orders of 1000 each -> total balance 2000
    const ord1Res = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 1 }] });
    const ord1Id = ord1Res.body.data.order.id as string;

    const ord2Res = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 1 }] });
    const ord2Id = ord2Res.body.data.order.id as string;

    // Regular payment > outstanding must be rejected unless advance is enabled
    const excessReject = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 2500,
        paymentMethod: 'CASH',
        isAdvancePayment: false,
      });
    expect(excessReject.status).toBe(400);
    expect(excessReject.body.error.code).toBe('PAYMENT_EXCEEDS_OUTSTANDING');

    // Over-allocation (allocations sum > amount) rejected
    const overAlloc = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 500,
        paymentMethod: 'UPI',
        allocations: [
          { orderId: ord1Id, amount: 300 },
          { orderId: ord2Id, amount: 300 },
        ],
      });
    expect(overAlloc.status).toBe(400);
    expect(overAlloc.body.error.code).toBe('OVER_ALLOCATION');

    // Partial + multi-order manual allocation with idempotency key (600 on ord1, 200 on ord2)
    const pay1 = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 800,
        paymentMethod: 'UPI',
        paymentReference: 'UPI-9901',
        idempotencyKey: 'idem-pay-800',
        allocations: [
          { orderId: ord1Id, amount: 600 },
          { orderId: ord2Id, amount: 200 },
        ],
      });
    expect(pay1.status).toBe(201);
    expect(pay1.body.data.payment.allocatedAmount).toBe(800);
    expect(pay1.body.data.payment.unallocatedAmount).toBe(0);

    // Retry duplicate submission with same idempotencyKey -> 409 DUPLICATE_PAYMENT
    const dupPay = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 800,
        paymentMethod: 'UPI',
        idempotencyKey: 'idem-pay-800',
        allocations: [{ orderId: ord1Id, amount: 600 }],
      });
    expect(dupPay.status).toBe(409);
    expect(dupPay.body.error.code).toBe('DUPLICATE_PAYMENT');

    // Verify order sync -> both PARTIALLY_PAID with paid+due = total
    const o1Detail = await request(app).get(`/api/v1/orders/${ord1Id}`).set('Cookie', owner.cookie);
    expect(o1Detail.body.data.order.paidAmount).toBe(600);
    expect(o1Detail.body.data.order.dueAmount).toBe(400);
    expect(o1Detail.body.data.order.paymentStatus).toBe('PARTIALLY_PAID');

    const o2Detail = await request(app).get(`/api/v1/orders/${ord2Id}`).set('Cookie', owner.cookie);
    expect(o2Detail.body.data.order.paidAmount).toBe(200);
    expect(o2Detail.body.data.order.dueAmount).toBe(800);
    expect(o2Detail.body.data.order.paymentStatus).toBe('PARTIALLY_PAID');

    // Advance FIFO payment of 1500: settles ord1 (400 -> PAID) + ord2 (800 -> PAID) + 300 unallocated advance credit!
    const advPay = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 1500,
        paymentMethod: 'BANK_TRANSFER',
        paymentReference: 'NEFT-771',
        isAdvancePayment: true,
        allocationMode: 'FIFO',
      });
    expect(advPay.status).toBe(201);
    const advPayId = advPay.body.data.payment.id as string;
    expect(advPay.body.data.payment.allocatedAmount).toBe(1200);
    expect(advPay.body.data.payment.unallocatedAmount).toBe(300);
    expect(advPay.body.data.payment.allocationStatus).toBe('PARTIALLY_ALLOCATED');

    const o1Paid = await request(app).get(`/api/v1/orders/${ord1Id}`).set('Cookie', owner.cookie);
    expect(o1Paid.body.data.order.paymentStatus).toBe('PAID');
    expect(o1Paid.body.data.order.dueAmount).toBe(0);

    // Check customer net advance balance (-300, unallocatedCredit=300, outstanding=0)
    const custMid = await request(app).get(`/api/v1/customers/${custId}`).set('Cookie', owner.cookie);
    expect(custMid.body.data.customer.outstandingBalance).toBe(0);
    expect(custMid.body.data.customer.advanceCredit).toBe(300);
    expect(custMid.body.data.customer.unallocatedCredit).toBe(300);

    // Create 3rd order of 1000 -> net balance becomes +700 (-300 advance + 1000 order)
    const ord3Res = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 1 }] });
    const ord3Id = ord3Res.body.data.order.id as string;

    // Allocate the existing 300 unallocated advance credit to ord3 (zero duplicate ledger credits!)
    const applyCredit = await request(app)
      .post(`/api/v1/payments/${advPayId}/allocate`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ allocations: [{ orderId: ord3Id, amount: 300 }] });
    expect(applyCredit.status).toBe(200);
    expect(applyCredit.body.data.payment.unallocatedAmount).toBe(0);
    expect(applyCredit.body.data.payment.allocationStatus).toBe('ALLOCATED');

    const o3After = await request(app).get(`/api/v1/orders/${ord3Id}`).set('Cookie', owner.cookie);
    expect(o3After.body.data.order.paidAmount).toBe(300);
    expect(o3After.body.data.order.dueAmount).toBe(700);
    expect(o3After.body.data.order.paymentStatus).toBe('PARTIALLY_PAID');

    const custEnd = await request(app).get(`/api/v1/customers/${custId}`).set('Cookie', owner.cookie);
    expect(custEnd.body.data.customer.outstandingBalance).toBe(700);
    expect(custEnd.body.data.customer.unallocatedCredit).toBe(0);

    // Live reconciliation check passes with zero discrepancies
    const recon = await request(app).get('/api/v1/ledger/reconciliation').set('Cookie', owner.cookie);
    expect(recon.status).toBe(200);
    expect(recon.body.data.reconciliation.isHealthy).toBe(true);
    expect(recon.body.data.reconciliation.discrepancyCount).toBe(0);
  });

  it('enforces explicit reversal or refund workflows when cancelling partially paid or paid orders without duplicate stock restore', async () => {
    const owner = await registerOwner('CancelPay');

    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ businessName: 'Galaxy Stores', creditLimit: 30000 });
    const custId = custRes.body.data.customer.id as string;

    const prodRes = await request(app)
      .post('/api/v1/products')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ sku: 'SUG-5', name: 'Sugar 5kg', unit: 'bag', sellingPrice: 500, costPrice: 400, initialStock: 20 });
    const prodId = prodRes.body.data.product.id as string;

    // Order A (1000), Pay 400 partial -> Cancel with CREDIT_TO_BALANCE
    const ordA = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 2 }] });
    const ordAId = ordA.body.data.order.id as string;

    const payA = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 400,
        paymentMethod: 'CASH',
        allocations: [{ orderId: ordAId, amount: 400 }],
      });
    const payAId = payA.body.data.payment.id as string;

    // Silent cancel without resolution must be blocked (409 PAID_ORDER_REQUIRES_REVERSAL)
    const silentCancel = await request(app)
      .post(`/api/v1/orders/${ordAId}/cancel`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ reason: 'Changed mind' });
    expect(silentCancel.status).toBe(409);
    expect(silentCancel.body.error.code).toBe('PAID_ORDER_REQUIRES_REVERSAL');

    // Cancel with CREDIT_TO_BALANCE
    const cancelCredit = await request(app)
      .post(`/api/v1/orders/${ordAId}/cancel`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ reason: 'Order cancelled by store', resolution: 'CREDIT_TO_BALANCE' });
    expect(cancelCredit.status).toBe(200);
    expect(cancelCredit.body.data.order.status).toBe('CANCELLED');
    expect(cancelCredit.body.data.order.cancellationResolution).toBe('CREDIT_TO_BALANCE');

    // Original payment preserved, allocation released back to unallocatedCredit = 400!
    const payAAfter = await request(app).get(`/api/v1/payments/${payAId}`).set('Cookie', owner.cookie);
    expect(payAAfter.body.data.payment.amount).toBe(400);
    expect(payAAfter.body.data.payment.allocatedAmount).toBe(0);
    expect(payAAfter.body.data.payment.unallocatedAmount).toBe(400);

    // Stock restored from 18 -> 20
    const prodAfterA = await request(app).get(`/api/v1/products/${prodId}`).set('Cookie', owner.cookie);
    expect(prodAfterA.body.data.product.stockQty).toBe(20);

    // Customer now holds 400 advance credit
    const custAfterA = await request(app).get(`/api/v1/customers/${custId}`).set('Cookie', owner.cookie);
    expect(custAfterA.body.data.customer.advanceCredit).toBe(400);
    expect(custAfterA.body.data.customer.unallocatedCredit).toBe(400);

    // Order B (1000), Pay 1000 full -> Cancel with REFUND_CUSTOMER (UPI refund)
    const ordB = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 2 }] });
    const ordBId = ordB.body.data.order.id as string;

    const payB = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: custId,
        amount: 1000,
        paymentMethod: 'UPI',
        isAdvancePayment: true,
        allocations: [{ orderId: ordBId, amount: 1000 }],
      });
    const payBId = payB.body.data.payment.id as string;

    const cancelRefund = await request(app)
      .post(`/api/v1/orders/${ordBId}/cancel`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        reason: 'Damaged dispatch pre-pickup',
        resolution: 'REFUND_CUSTOMER',
        refundMethod: 'UPI',
        refundReference: 'UPI-REF-88',
      });
    expect(cancelRefund.status).toBe(200);
    expect(cancelRefund.body.data.order.paymentRefunds).toHaveLength(1);
    expect(cancelRefund.body.data.order.paymentRefunds[0].amount).toBe(1000);

    // PayB preserved with allocationStatus = REFUNDED
    const payBAfter = await request(app).get(`/api/v1/payments/${payBId}`).set('Cookie', owner.cookie);
    expect(payBAfter.body.data.payment.amount).toBe(1000);
    expect(payBAfter.body.data.payment.refundedAmount).toBe(1000);
    expect(payBAfter.body.data.payment.unallocatedAmount).toBe(0);
    expect(payBAfter.body.data.payment.allocationStatus).toBe('REFUNDED');

    // Duplicate cancellation blocked
    const dupCancel = await request(app)
      .post(`/api/v1/orders/${ordBId}/cancel`)
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ reason: 'Double attempt', resolution: 'REFUND_CUSTOMER', refundMethod: 'CASH' });
    expect(dupCancel.status).toBe(409);

    // Stock back at 20, advance credit still 400 (from Order A credit note), reconciliation 100% healthy!
    const prodEnd = await request(app).get(`/api/v1/products/${prodId}`).set('Cookie', owner.cookie);
    expect(prodEnd.body.data.product.stockQty).toBe(20);

    const custEnd = await request(app).get(`/api/v1/customers/${custId}`).set('Cookie', owner.cookie);
    expect(custEnd.body.data.customer.advanceCredit).toBe(400);

    const recon = await request(app).get('/api/v1/reports/reconciliation').set('Cookie', owner.cookie);
    expect(recon.body.data.reconciliation.isHealthy).toBe(true);
  });
});
