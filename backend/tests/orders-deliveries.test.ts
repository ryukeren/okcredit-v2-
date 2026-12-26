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
    'TRUNCATE TABLE "deliveries", "order_items", "orders", "stock_movements", "products", "customers", "sessions", "staff_invitations", "users", "tenants" RESTART IDENTITY CASCADE;'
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

describe('OkCredit v2 Phase 2 — Orders & Delivery Workflows', () => {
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

  it('validates credit limits, stock, atomic rollback, concurrency, and stock-restoring cancellation', async () => {
    const tA = await createTenantWithOwnerAndStaff('A');
    const tB = await createTenantWithOwnerAndStaff('B');

    // Customer with zero credit limit -> credit order must fail safely
    const zeroLimitCustRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ businessName: 'Zero Credit Retailer', creditLimit: 0 });
    const zeroCustId = zeroLimitCustRes.body.data.customer.id as string;

    // Customer with 5000 credit limit and 1000 opening balance (4000 available)
    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({
        businessName: 'City Grocers',
        phone: '9988776655',
        address: 'Market Road 14',
        creditLimit: 5000,
        openingBalance: 1000,
      });
    const custId = custRes.body.data.customer.id as string;

    // Tenant B customer
    const custBRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', tB.owner.cookie)
      .set('x-csrf-token', tB.owner.csrf)
      .send({ businessName: 'Foreign Shop', creditLimit: 50000 });
    const foreignCustId = custBRes.body.data.customer.id as string;

    // Product 1: 1000 each, stock 5
    const p1Res = await request(app)
      .post('/api/v1/products')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ sku: 'TEA-5KG', name: 'Assam Tea 5kg', unit: 'box', sellingPrice: 1000, costPrice: 800, initialStock: 5 });
    const p1Id = p1Res.body.data.product.id as string;

    // Product 2: 500 each, stock 1 (used to test atomic rollback on partial cart failure)
    const p2Res = await request(app)
      .post('/api/v1/products')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ sku: 'SUG-10KG', name: 'Refined Sugar 10kg', unit: 'bag', sellingPrice: 500, costPrice: 400, initialStock: 1 });
    const p2Id = p2Res.body.data.product.id as string;

    // Reject zero credit limit
    const zeroLimitAttempt = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: zeroCustId, items: [{ productId: p1Id, quantity: 1 }] });
    expect(zeroLimitAttempt.status).toBe(400);
    expect(zeroLimitAttempt.body.error.code).toBe('CREDIT_LIMIT_NOT_SET');

    // Reject foreign customer
    const foreignCustAttempt = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: foreignCustId, items: [{ productId: p1Id, quantity: 1 }] });
    expect(foreignCustAttempt.status).toBe(404);

    // Atomic rollback test: p1 has stock, p2 requests 2 > stock 1 -> p1 must remain 5
    const rollbackAttempt = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({
        customerId: custId,
        items: [
          { productId: p1Id, quantity: 2 },
          { productId: p2Id, quantity: 2 },
        ],
      });
    expect(rollbackAttempt.status).toBe(400);
    expect(rollbackAttempt.body.error.code).toBe('INSUFFICIENT_STOCK');
    const p1Check = await request(app).get(`/api/v1/products/${p1Id}`).set('Cookie', tA.owner.cookie);
    expect(p1Check.body.data.product.stockQty).toBe(5);

    // Exceeding credit limit (5 * 1000 = 5000 > 4000 available)
    const creditExceeded = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: custId, items: [{ productId: p1Id, quantity: 5 }] });
    expect(creditExceeded.status).toBe(400);
    expect(creditExceeded.body.error.code).toBe('CREDIT_LIMIT_EXCEEDED');

    // Successful order creation (2 * 1000 = 2000; unpaid; delivery SCHEDULED)
    const okOrder = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: custId, items: [{ productId: p1Id, quantity: 2 }], notes: 'Deliver before noon' });
    expect(okOrder.status).toBe(201);
    const orderId = okOrder.body.data.order.id as string;
    expect(okOrder.body.data.order.totalAmount).toBe(2000);
    expect(okOrder.body.data.order.paidAmount).toBe(0);
    expect(okOrder.body.data.order.dueAmount).toBe(2000);
    expect(okOrder.body.data.order.paymentStatus).toBe('UNPAID');
    expect(okOrder.body.data.order.delivery.deliveryStatus).toBe('SCHEDULED');

    // Verify stock deducted (5 -> 3) & customer balance updated (1000 + 2000 = 3000)
    const p1AfterOrder = await request(app).get(`/api/v1/products/${p1Id}`).set('Cookie', tA.owner.cookie);
    expect(p1AfterOrder.body.data.product.stockQty).toBe(3);

    const custAfterOrder = await request(app).get(`/api/v1/customers/${custId}`).set('Cookie', tA.owner.cookie);
    expect(custAfterOrder.body.data.customer.outstandingBalance).toBe(3000);

    // Concurrent order race on remaining 3 units (two parallel orders of 2 each -> 1 succeeds, 1 fails)
    const [race1, race2] = await Promise.all([
      request(app)
        .post('/api/v1/orders')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({ customerId: custId, items: [{ productId: p1Id, quantity: 2 }] }),
      request(app)
        .post('/api/v1/orders')
        .set('Cookie', tA.owner.cookie)
        .set('x-csrf-token', tA.owner.csrf)
        .send({ customerId: custId, items: [{ productId: p1Id, quantity: 2 }] }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort();
    expect(raceStatuses).toEqual([201, 400]);

    // Cancel first order -> restores 2 units, preserves order history, sets delivery CANCELLED
    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ reason: 'Customer requested postponement' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.order.status).toBe('CANCELLED');
    expect(cancelRes.body.data.order.delivery.deliveryStatus).toBe('CANCELLED');

    const p1AfterCancel = await request(app).get(`/api/v1/products/${p1Id}`).set('Cookie', tA.owner.cookie);
    expect(p1AfterCancel.body.data.product.stockQty).toBe(3); // 3 - 2(race) + 2(cancel) = 3

    // Duplicate cancellation prevented
    const dupCancel = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ reason: 'Retry' });
    expect(dupCancel.status).toBe(409);

    // Staff cannot access Owner customer/product/order administration endpoints
    const staffCust = await request(app).get('/api/v1/customers').set('Cookie', tA.staff.cookie);
    expect(staffCust.status).toBe(403);
    const staffOrders = await request(app).get('/api/v1/orders').set('Cookie', tA.staff.cookie);
    expect(staffOrders.status).toBe(403);
  });

  it('enforces delivery staff assignment, cross-tenant rejection, state machine, failure & rescheduling', async () => {
    const tA = await createTenantWithOwnerAndStaff('DelA');
    const tB = await createTenantWithOwnerAndStaff('DelB');

    // Also add second staff in Tenant A so we verify staff sees ONLY their own deliveries
    const invA2 = await request(app)
      .post('/api/v1/invitations')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ inviteeName: 'Second Driver', staffTitle: 'Driver' });
    const staffA2Res = await request(app).post('/api/v1/invitations/accept').send({
      token: invA2.body.data.inviteToken,
      username: 'driver.dela2',
      password: 'StaffPassword!123',
      confirmPassword: 'StaffPassword!123',
    });
    const staffA2Cookie = cookieFrom(staffA2Res);

    const cust = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ businessName: 'Delivery Mart', phone: '9123456780', address: 'MG Road 88', creditLimit: 50000 });
    const prod = await request(app)
      .post('/api/v1/products')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ sku: 'FLOUR-50', name: 'Wheat Flour 50kg', unit: 'bag', sellingPrice: 1500, costPrice: 1300, initialStock: 20 });

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ customerId: cust.body.data.customer.id, items: [{ productId: prod.body.data.product.id, quantity: 2 }] });
    const deliveryId = orderRes.body.data.order.delivery.id as string;

    // Reject assigning staff from Tenant B
    const crossAssign = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/assign`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ assignedStaffId: tB.staff.id });
    expect(crossAssign.status).toBe(400);
    expect(crossAssign.body.error.code).toBe('INVALID_STAFF_TENANT');

    // Invalid transition before assignment (cannot dispatch unassigned)
    const dispatchNoStaff = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ deliveryStatus: 'DISPATCHED' });
    expect(dispatchNoStaff.status).toBe(400);
    expect(dispatchNoStaff.body.error.code).toBe('STAFF_REQUIRED_FOR_DISPATCH');

    // Invalid direct jump SCHEDULED -> DELIVERED
    const badJump = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ deliveryStatus: 'DELIVERED' });
    expect(badJump.status).toBe(400);
    expect(badJump.body.error.code).toBe('INVALID_DELIVERY_TRANSITION');

    // Assign to Tenant A's primary staff
    const assignOk = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/assign`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ assignedStaffId: tA.staff.id });
    expect(assignOk.status).toBe(200);
    expect(assignOk.body.data.delivery.assignedStaffId).toBe(tA.staff.id);

    // Staff 1 sees their delivery; Staff 2 sees 0 and gets 403 on detail
    const my1 = await request(app).get('/api/v1/deliveries/my').set('Cookie', tA.staff.cookie);
    expect(my1.status).toBe(200);
    expect(my1.body.data.deliveries).toHaveLength(1);

    const my2 = await request(app).get('/api/v1/deliveries/my').set('Cookie', staffA2Cookie);
    expect(my2.status).toBe(200);
    expect(my2.body.data.deliveries).toHaveLength(0);

    const forbiddenDetail = await request(app)
      .get(`/api/v1/deliveries/${deliveryId}`)
      .set('Cookie', staffA2Cookie);
    expect(forbiddenDetail.status).toBe(403);

    // Staff starts delivery (SCHEDULED -> DISPATCHED -> IN_TRANSIT), then marks FAILED
    const startRes = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.staff.cookie)
      .set('x-csrf-token', tA.staff.csrf)
      .send({ deliveryStatus: 'DISPATCHED' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.delivery.deliveryStatus).toBe('DISPATCHED');

    const transitRes = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.staff.cookie)
      .set('x-csrf-token', tA.staff.csrf)
      .send({ deliveryStatus: 'IN_TRANSIT' });
    expect(transitRes.status).toBe(200);

    const failRes = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.staff.cookie)
      .set('x-csrf-token', tA.staff.csrf)
      .send({ deliveryStatus: 'FAILED', notes: 'Shop closed at arrival' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.data.delivery.deliveryStatus).toBe('FAILED');
    // Failure must NOT alter order financial fields
    expect(failRes.body.data.delivery.order.dueAmount).toBe(3000);
    expect(failRes.body.data.delivery.order.paymentStatus).toBe('UNPAID');

    // Owner reschedules FAILED -> SCHEDULED, then Staff completes -> DELIVERED
    const resched = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/reschedule`)
      .set('Cookie', tA.owner.cookie)
      .set('x-csrf-token', tA.owner.csrf)
      .send({ notes: 'Retry next morning' });
    expect(resched.status).toBe(200);
    expect(resched.body.data.delivery.deliveryStatus).toBe('SCHEDULED');

    await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.staff.cookie)
      .set('x-csrf-token', tA.staff.csrf)
      .send({ deliveryStatus: 'DISPATCHED' });
    const delivered = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}/status`)
      .set('Cookie', tA.staff.cookie)
      .set('x-csrf-token', tA.staff.csrf)
      .send({ deliveryStatus: 'DELIVERED', notes: 'Delivered to manager' });
    expect(delivered.status).toBe(200);
    expect(delivered.body.data.delivery.deliveryStatus).toBe('DELIVERED');
    expect(delivered.body.data.delivery.order.status).toBe('DELIVERED');
    expect(delivered.body.data.delivery.order.paymentStatus).toBe('UNPAID');
  });
});
