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

async function createTenantWithOwnerAndStaff(suffix: string) {
  const ownerRes = await request(app).post('/api/v1/auth/register-owner').send({
    fullName: `Owner ${suffix}`,
    businessName: `Wholesale ${suffix}`,
    username: `owner.${suffix.toLowerCase()}`,
    password: 'StrongPassword!123',
    confirmPassword: 'StrongPassword!123',
  });
  const ownerCookie = cookieFrom(ownerRes);
  const ownerCsrf = ownerRes.body.data.csrfToken as string;

  const invRes = await request(app)
    .post('/api/v1/invitations')
    .set('Cookie', ownerCookie)
    .set('x-csrf-token', ownerCsrf)
    .send({ inviteeName: `Driver ${suffix}`, staffTitle: 'Driver' });

  const staffRes = await request(app).post('/api/v1/invitations/accept').send({
    token: invRes.body.data.inviteToken,
    username: `driver.${suffix.toLowerCase()}`,
    password: 'StaffPassword!123',
    confirmPassword: 'StaffPassword!123',
  });

  return {
    tenantId: ownerRes.body.data.tenant.id as string,
    owner: { cookie: ownerCookie, csrf: ownerCsrf, id: ownerRes.body.data.user.id as string },
    staff: {
      cookie: cookieFrom(staffRes),
      csrf: staffRes.body.data.csrfToken as string,
      id: staffRes.body.data.user.id as string,
    },
  };
}

describe('OkCredit v2 Phase 3 — Multi-Tenancy, Concurrency, Analytics & Reports', () => {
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

  it('enforces multi-tenant isolation and owner-only RBAC across payments, ledger & financial reports', async () => {
    const tA = await createTenantWithOwnerAndStaff('FinA');
    const tB = await createTenantWithOwnerAndStaff('FinB');

    const custA = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ businessName: 'Tenant A Shop', creditLimit: 20000, openingBalance: 1000 });
    const custAId = custA.body.data.customer.id as string;

    const payA = await request(app)
      .post('/api/v1/payments')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: custAId, amount: 500, paymentMethod: 'CASH' });
    expect(payA.status).toBe(201);
    const payAId = payA.body.data.payment.id as string;

    // Tenant B cannot view Tenant A's payment, ledger, statement, or analytics
    const bListPay = await request(app).get('/api/v1/payments').set('Cookie', tB.owner.cookie);
    expect(bListPay.status).toBe(200);
    expect(bListPay.body.data.payments).toHaveLength(0);

    const bGetPay = await request(app).get(`/api/v1/payments/${payAId}`).set('Cookie', tB.owner.cookie);
    expect(bGetPay.status).toBe(404);

    const bLedger = await request(app).get('/api/v1/ledger').set('Cookie', tB.owner.cookie);
    expect(bLedger.status).toBe(200);
    expect(bLedger.body.data.entries).toHaveLength(0);

    const bStmt = await request(app)
      .get(`/api/v1/ledger/customers/${custAId}/statement`)
      .set('Cookie', tB.owner.cookie);
    expect(bStmt.status).toBe(404);

    const bOverview = await request(app).get('/api/v1/analytics/overview').set('Cookie', tB.owner.cookie);
    expect(bOverview.status).toBe(200);
    expect(bOverview.body.data.analytics.kpis.amountCollected).toBe(0);
    expect(bOverview.body.data.analytics.kpis.totalSalesValue).toBe(0);

    // Staff cannot access payments, ledger, or reports (403 INSUFFICIENT_ROLE)
    expect((await request(app).get('/api/v1/payments').set('Cookie', tA.staff.cookie)).status).toBe(403);
    expect((await request(app).get('/api/v1/ledger').set('Cookie', tA.staff.cookie)).status).toBe(403);
    expect((await request(app).get('/api/v1/reports/sales').set('Cookie', tA.staff.cookie)).status).toBe(403);
    expect((await request(app).get('/api/v1/analytics/overview').set('Cookie', tA.staff.cookie)).status).toBe(403);
  });

  it('prevents concurrent duplicate payment postings, double allocations, and races between payment and cancellation', async () => {
    const tA = await createTenantWithOwnerAndStaff('Race');

    const cust = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ businessName: 'Concurrency Traders', creditLimit: 50000 });
    const custId = cust.body.data.customer.id as string;

    const prod = await request(app)
      .post('/api/v1/products')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ sku: 'RACE-1', name: 'Rice Bag', unit: 'bag', sellingPrice: 1000, costPrice: 800, initialStock: 20 });
    const prodId = prod.body.data.product.id as string;

    const ord1 = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 1 }] });
    const ord1Id = ord1.body.data.order.id as string;

    // 1. Two simultaneous requests with the SAME idempotencyKey -> 1 succeeds (201), 1 conflicts (409)
    const [pA, pB] = await Promise.all([
      request(app)
        .post('/api/v1/payments')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({
          customerId: custId,
          amount: 400,
          paymentMethod: 'CASH',
          idempotencyKey: 'concurrent-idem-1',
          allocations: [{ orderId: ord1Id, amount: 400 }],
        }),
      request(app)
        .post('/api/v1/payments')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({
          customerId: custId,
          amount: 400,
          paymentMethod: 'CASH',
          idempotencyKey: 'concurrent-idem-1',
          allocations: [{ orderId: ord1Id, amount: 400 }],
        }),
    ]);
    expect([pA.status, pB.status].sort()).toEqual([201, 409]);

    // Remaining due on ord1 is 600. Race two payments of 600 each -> strictly 1 succeeds, 1 rejected
    const [race1, race2] = await Promise.all([
      request(app)
        .post('/api/v1/payments')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({
          customerId: custId,
          amount: 600,
          paymentMethod: 'UPI',
          allocations: [{ orderId: ord1Id, amount: 600 }],
        }),
      request(app)
        .post('/api/v1/payments')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({
          customerId: custId,
          amount: 600,
          paymentMethod: 'UPI',
          allocations: [{ orderId: ord1Id, amount: 600 }],
        }),
    ]);
    expect([race1.status, race2.status].sort()).toEqual([201, 400]);

    // 2. Payment vs Order Cancellation race on a fresh order
    const ord2 = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 1 }] });
    const ord2Id = ord2.body.data.order.id as string;

    const [payRace, cancelRace] = await Promise.all([
      request(app)
        .post('/api/v1/payments')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({
          customerId: custId,
          amount: 500,
          paymentMethod: 'CASH',
          allocations: [{ orderId: ord2Id, amount: 500 }],
        }),
      request(app)
        .post(`/api/v1/orders/${ord2Id}/cancel`)
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({ reason: 'Race check' }),
    ]);

    // Regardless of transaction execution order, either cancel failed because payment landed first (409)
    // OR payment failed because cancel landed first (400) -> NO corrupted state & reconciliation is healthy!
    expect([200, 201]).toContain(Math.min(payRace.status, cancelRace.status));
    expect([400, 409]).toContain(Math.max(payRace.status, cancelRace.status));

    const recon = await request(app).get('/api/v1/ledger/reconciliation').set('Cookie', tA.owner.cookie);
    expect(recon.status).toBe(200);
    expect(recon.body.data.reconciliation.isHealthy).toBe(true);
  });

  it('aggregates accurate sales, collections, product margins, top customers, outstanding reports & detects tampered discrepancies without auto-mutation', async () => {
    const owner = (await createTenantWithOwnerAndStaff('RepA')).owner;

    // Empty analytics dataset returns clean zeros
    const emptyOverview = await request(app)
      .get('/api/v1/analytics/overview?granularity=monthly')
      .set('Cookie', owner.cookie);
    expect(emptyOverview.status).toBe(200);
    expect(emptyOverview.body.data.analytics.kpis.totalSalesValue).toBe(0);
    expect(emptyOverview.body.data.analytics.kpis.collectionRate).toBe(0);
    expect(emptyOverview.body.data.analytics.trends).toHaveLength(0);

    // Seed two customers and two products
    const c1 = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ businessName: 'Metro Mart', creditLimit: 50000 });
    const c1Id = c1.body.data.customer.id as string;

    const c2 = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ businessName: 'Sunrise Kirana', creditLimit: 50000 });
    const c2Id = c2.body.data.customer.id as string;

    const p1 = await request(app)
      .post('/api/v1/products')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ sku: 'SKU-TEA', name: 'Assam Tea', unit: 'box', sellingPrice: 1200, costPrice: 900, initialStock: 20 });
    const p1Id = p1.body.data.product.id as string;

    const p2 = await request(app)
      .post('/api/v1/products')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ sku: 'SKU-OIL', name: 'Mustard Oil', unit: 'btl', sellingPrice: 800, costPrice: 600, initialStock: 20 });
    const p2Id = p2.body.data.product.id as string;

    // Orders: Metro Mart = 2*1200 = 2400; Sunrise Kirana = 1*800 = 800 (total sales value = 3200)
    const o1 = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: c1Id,
        items: [{ productId: p1Id, quantity: 2 }],
        dueDate: new Date(Date.now() - 86400000).toISOString(), // already overdue by 1 day
      });
    const o1Id = o1.body.data.order.id as string;

    await request(app)
      .post('/api/v1/orders')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ customerId: c2Id, items: [{ productId: p2Id, quantity: 1 }] });

    // Collect 1000 CASH for o1 (leaves 1400 overdue on o1), plus 800 UPI advance on Metro (total collected = 1800)
    await request(app)
      .post('/api/v1/payments')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        customerId: c1Id,
        amount: 1000,
        paymentMethod: 'CASH',
        allocations: [{ orderId: o1Id, amount: 1000 }],
      });

    // Overview KPIs check: totalSalesValue=3200, amountCollected=1000, outstandingReceivables=2200, orders=2, AOV=1600, rate=31.25%
    const ov = await request(app)
      .get('/api/v1/analytics/overview?granularity=daily')
      .set('Cookie', owner.cookie);
    expect(ov.status).toBe(200);
    expect(ov.body.data.analytics.kpis.totalSalesValue).toBe(3200);
    expect(ov.body.data.analytics.kpis.amountCollected).toBe(1000);
    expect(ov.body.data.analytics.kpis.outstandingReceivables).toBe(2200);
    expect(ov.body.data.analytics.kpis.overdueReceivables).toBe(1400);
    expect(ov.body.data.analytics.kpis.numberOfOrders).toBe(2);
    expect(ov.body.data.analytics.kpis.averageOrderValue).toBe(1600);
    expect(ov.body.data.analytics.kpis.collectionRate).toBe(31.25);

    // Date filter in far future returns 0 in-range sales/collections
    const futureOv = await request(app)
      .get('/api/v1/analytics/overview?dateFrom=2035-01-01&dateTo=2035-01-31')
      .set('Cookie', owner.cookie);
    expect(futureOv.body.data.analytics.kpis.totalSalesValue).toBe(0);
    expect(futureOv.body.data.analytics.kpis.amountCollected).toBe(0);

    // Verify Product Sales & Top Customers reports
    const prodRep = await request(app).get('/api/v1/reports/products').set('Cookie', owner.cookie);
    expect(prodRep.status).toBe(200);
    expect(prodRep.body.data.products[0].sku).toBe('SKU-TEA');
    expect(prodRep.body.data.products[0].salesValue).toBe(2400);
    expect(prodRep.body.data.products[0].grossMargin).toBe(600);

    const custRep = await request(app).get('/api/v1/reports/top-customers').set('Cookie', owner.cookie);
    expect(custRep.status).toBe(200);
    expect(custRep.body.data.customers[0].businessName).toBe('Metro Mart');

    const outRep = await request(app)
      .get('/api/v1/reports/outstanding?onlyWithBalance=true')
      .set('Cookie', owner.cookie);
    expect(outRep.status).toBe(200);
    expect(outRep.body.data.summary.totalReceivables).toBe(2200);
    expect(outRep.body.data.summary.totalOverdue).toBe(1400);

    // Reconciliation discrepancy detection: simulate corrupted order paid_amount directly in SQL and ensure detection without rewriting history
    await prisma.$executeRawUnsafe(
      `UPDATE "orders" SET "paid_amount" = 999, "due_amount" = 1401 WHERE "id" = '${o1Id}'::uuid;`
    );
    const badRecon = await request(app).get('/api/v1/reports/reconciliation').set('Cookie', owner.cookie);
    expect(badRecon.status).toBe(200);
    expect(badRecon.body.data.reconciliation.isHealthy).toBe(false);
    expect(badRecon.body.data.reconciliation.discrepancyCount).toBeGreaterThanOrEqual(1);
    // Verify it did NOT auto-rewrite orders.paid_amount
    const checkOrder = await request(app).get(`/api/v1/orders/${o1Id}`).set('Cookie', owner.cookie);
    expect(checkOrder.body.data.order.paidAmount).toBe(999);
  });
});
