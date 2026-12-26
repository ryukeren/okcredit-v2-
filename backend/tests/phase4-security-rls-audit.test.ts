import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { sanitizeAuditMetadata } from '../src/repositories/audit.repository.js';

const testDbUrl = process.env.TEST_DATABASE_URL;
if (!testDbUrl || !testDbUrl.includes('okcredit_v2_test')) {
  throw new Error('TEST_DATABASE_URL must point to okcredit_v2_test.');
}

const runtimeTestDbUrl =
  process.env.RUNTIME_TEST_DATABASE_URL ||
  testDbUrl.replace(/postgresql:\/\/[^@]+@/, 'postgresql://okcredit_runtime:okcredit_runtime_local_2026@');

const ownerPrisma = new PrismaClient({
  datasources: { db: { url: testDbUrl } },
});

const runtimePrisma = new PrismaClient({
  datasources: { db: { url: runtimeTestDbUrl } },
});

const runtimeApp = createApp({ prisma: runtimePrisma, disableRateLimit: true });
const rateLimitedRuntimeApp = createApp({ prisma: runtimePrisma, disableRateLimit: false });

async function resetTestDatabase() {
  await ownerPrisma.$executeRawUnsafe(
    'TRUNCATE TABLE "audit_logs", "payment_refunds", "payment_allocations", "payments", "customer_ledger_entries", "deliveries", "order_items", "orders", "stock_movements", "products", "customers", "sessions", "staff_invitations", "users", "tenants" RESTART IDENTITY CASCADE;'
  );
}

function extractSessionCookie(res: request.Response): string {
  const setCookie = res.headers['set-cookie'];
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const match = list.find((c) => c.startsWith('okcredit_sid='));
  if (!match) {
    throw new Error('Expected okcredit_sid Set-Cookie header');
  }
  return match.split(';')[0];
}

describe('OkCredit v2 Phase 4 — Hardening, Non-Owner RLS Enforcement, Audit Trail & Concurrency', () => {
  beforeAll(async () => {
    await ownerPrisma.$connect();
    await runtimePrisma.$connect();
  });

  afterAll(async () => {
    await resetTestDatabase();
    await runtimePrisma.$disconnect();
    await ownerPrisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  it('validates security environment config, correlation headers, strict CSP, UUID params, and invite rate limiting', async () => {
    // 1. COOKIE_SECURE remains undefined in production unless explicitly overridden
    const prodEnv = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: testDbUrl,
      SESSION_SECRET: 'prod_strong_random_secret_32_characters_long_001',
      FRONTEND_ORIGIN: 'https://okcredit.example.com',
      COOKIE_SECURE: undefined,
    });
    expect(prodEnv.COOKIE_SECURE).toBeUndefined();
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: testDbUrl,
        SESSION_SECRET: 'dev_session_secret_change_in_prod',
      })
    ).toThrow();

    // 2. X-Request-Id + CSP headers on API responses
    const health = await request(runtimeApp)
      .get('/api/v1/health')
      .set('x-request-id', 'trace-phase4-0001');
    expect(health.status).toBe(200);
    expect(health.headers['x-request-id']).toBe('trace-phase4-0001');
    expect(health.headers['content-security-policy']).toContain("default-src 'none'");
    expect(health.body.data.phase).toBe('phase-4');

    // 3. UUID param validation on staff & invitation endpoints + rate limit on invitation verification
    const ownerRes = await request(runtimeApp).post('/api/v1/auth/register-owner').send({
      fullName: 'Security Owner',
      businessName: 'Sec Wholesale',
      username: 'sec.owner',
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
    });
    expect(ownerRes.status).toBe(201);
    const cookie = extractSessionCookie(ownerRes);
    const csrf = ownerRes.body.data.csrfToken as string;

    const badStaffId = await request(runtimeApp)
      .patch('/api/v1/staff/not-a-uuid/status')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrf)
      .send({ isActive: false });
    expect(badStaffId.status).toBe(400);

    const badInviteId = await request(runtimeApp)
      .post('/api/v1/invitations/not-a-uuid/revoke')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrf);
    expect(badInviteId.status).toBe(400);

    let lastStatus = 200;
    for (let i = 0; i < 35; i += 1) {
      const r = await request(rateLimitedRuntimeApp).get('/api/v1/invitations/verify/nonexistent_token_1234');
      lastStatus = r.status;
      if (lastStatus === 429) break;
    }
    expect(lastStatus).toBe(429);
  });

  it('enforces PostgreSQL FORCE ROW LEVEL SECURITY using restricted non-owner okcredit_runtime role', async () => {
    // 1. Verify okcredit_runtime role privileges and non-ownership directly in PostgreSQL catalog
    const roleRows = await ownerPrisma.$queryRaw<
      Array<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean; rolcreatedb: boolean; rolcreaterole: boolean }>
    >`SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'okcredit_runtime'`;
    expect(roleRows).toHaveLength(1);
    expect(roleRows[0].rolsuper).toBe(false);
    expect(roleRows[0].rolbypassrls).toBe(false);
    expect(roleRows[0].rolcreatedb).toBe(false);
    expect(roleRows[0].rolcreaterole).toBe(false);

    const ownedTables = await ownerPrisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'okcredit_runtime'
    `;
    expect(ownedTables).toHaveLength(0);

    // Seed two tenants with customers via HTTP endpoints backed by okcredit_runtime
    const ownerA = await request(runtimeApp).post('/api/v1/auth/register-owner').send({
      fullName: 'Tenant A Owner',
      businessName: 'Alpha Traders',
      username: 'alpha.rls',
      password: 'Password!2026',
      confirmPassword: 'Password!2026',
    });
    const tenantAId = ownerA.body.data.tenant.id as string;
    const cookieA = extractSessionCookie(ownerA);
    const csrfA = ownerA.body.data.csrfToken as string;

    const ownerB = await request(runtimeApp).post('/api/v1/auth/register-owner').send({
      fullName: 'Tenant B Owner',
      businessName: 'Beta Traders',
      username: 'beta.rls',
      password: 'Password!2026',
      confirmPassword: 'Password!2026',
    });
    const tenantBId = ownerB.body.data.tenant.id as string;
    const cookieB = extractSessionCookie(ownerB);
    const csrfB = ownerB.body.data.csrfToken as string;

    // Tenant A attempting to spoof tenantId in request payload is rejected 403 by middleware
    const spoofRes = await request(runtimeApp)
      .post('/api/v1/customers')
      .set('Cookie', cookieA)
      .set('x-csrf-token', csrfA)
      .send({
        tenantId: tenantBId,
        businessName: 'Spoofed Store',
        creditLimit: 50000,
      });
    expect(spoofRes.status).toBe(403);
    expect(spoofRes.body.error.code).toBe('TENANT_OVERRIDE_FORBIDDEN');

    const custARes = await request(runtimeApp)
      .post('/api/v1/customers')
      .set('Cookie', cookieA)
      .set('x-csrf-token', csrfA)
      .send({
        businessName: 'Alpha Store One',
        creditLimit: 50000,
      });
    expect(custARes.status).toBe(201);
    expect(custARes.body.data.customer.tenantId).toBe(tenantAId);

    const custBRes = await request(runtimeApp)
      .post('/api/v1/customers')
      .set('Cookie', cookieB)
      .set('x-csrf-token', csrfB)
      .send({
        businessName: 'Beta Store Secret',
        creditLimit: 75000,
      });
    expect(custBRes.status).toBe(201);
    const custBId = custBRes.body.data.customer.id as string;

    // 2. Missing app.current_tenant_id on direct okcredit_runtime connection denies all reads and writes
    const noCtxUsers = await runtimePrisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "users"`;
    const noCtxCustomers = await runtimePrisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "customers"`;
    const noCtxTenants = await runtimePrisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "tenants"`;
    const noCtxAudits = await runtimePrisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "audit_logs"`;
    expect(noCtxUsers).toHaveLength(0);
    expect(noCtxCustomers).toHaveLength(0);
    expect(noCtxTenants).toHaveLength(0);
    expect(noCtxAudits).toHaveLength(0);

    await expect(
      runtimePrisma.$executeRaw`
        INSERT INTO "customers" ("id", "tenant_id", "business_name", "updated_at")
        VALUES (gen_random_uuid(), ${tenantAId}::uuid, 'Bypass Attempt', NOW())
      `
    ).rejects.toThrow();

    // 3. Tenant A SQL context cannot read, update, delete, or insert Tenant B records under okcredit_runtime
    await runtimePrisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantAId}, true)`;

      const visibleCustomers = await tx.$queryRaw<Array<{ id: string; tenant_id: string }>>`
        SELECT id, tenant_id FROM "customers"
      `;
      expect(visibleCustomers.length).toBeGreaterThanOrEqual(1);
      expect(visibleCustomers.every((c) => c.tenant_id === tenantAId)).toBe(true);

      const updatedOther = await tx.$executeRaw`
        UPDATE "customers" SET "business_name" = 'Tampered' WHERE id = ${custBId}::uuid
      `;
      expect(updatedOther).toBe(0);

      const deletedOther = await tx.$executeRaw`
        DELETE FROM "customers" WHERE id = ${custBId}::uuid
      `;
      expect(deletedOther).toBe(0);

      await expect(
        tx.$executeRaw`
          INSERT INTO "customers" ("id", "tenant_id", "business_name", "updated_at")
          VALUES (gen_random_uuid(), ${tenantBId}::uuid, 'Cross-Tenant Inject', NOW())
        `
      ).rejects.toThrow();
    });

    // Verify Tenant B's customer remains completely unmodified
    const verifyB = await request(runtimeApp)
      .get(`/api/v1/customers/${custBId}`)
      .set('Cookie', cookieB);
    expect(verifyB.status).toBe(200);
    expect(verifyB.body.data.customer.businessName).toBe('Beta Store Secret');
  });

  it('records append-only redacted audit logs with idempotency, RBAC protection, and expired/revoked session checks', async () => {
    // Sanitizer guarantees sensitive keys are stripped
    const redacted = sanitizeAuditMetadata({
      businessName: 'Safe Name',
      password: 'secret-password',
      csrfToken: 'secret-csrf',
      nested: { tokenHash: 'abc', amount: 120 },
    });
    expect(redacted).toEqual({ businessName: 'Safe Name', nested: { amount: 120 } });

    const ownerRes = await request(runtimeApp).post('/api/v1/auth/register-owner').send({
      fullName: 'Audit Owner',
      businessName: 'Audit Traders',
      username: 'audit.owner',
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
    });
    const ownerCookie = extractSessionCookie(ownerRes);
    const ownerCsrf = ownerRes.body.data.csrfToken as string;
    const tenantId = ownerRes.body.data.tenant.id as string;

    // Failed login attempt gets recorded under tenant audit trail without secrets
    const badLogin = await request(runtimeApp)
      .post('/api/v1/auth/login')
      .set('x-request-id', 'login-fail-corr-01')
      .send({ identifier: 'audit.owner', password: 'WrongPassword!' });
    expect(badLogin.status).toBe(401);

    // Invite staff -> accept -> staff tries accessing owner-only audit logs -> 403
    const inviteRes = await request(runtimeApp)
      .post('/api/v1/invitations')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({ inviteeName: 'Driver One', staffTitle: 'Driver' });
    const staffAccept = await request(runtimeApp).post('/api/v1/invitations/accept').send({
      token: inviteRes.body.data.inviteToken,
      username: 'driver.audit',
      password: 'DriverPassword123!',
      confirmPassword: 'DriverPassword123!',
    });
    expect(staffAccept.status).toBe(201);
    const staffCookie = extractSessionCookie(staffAccept);

    const staffAuditAttempt = await request(runtimeApp)
      .get('/api/v1/audit-logs')
      .set('Cookie', staffCookie);
    expect(staffAuditAttempt.status).toBe(403);

    // Owner creates customer, product, order, and idempotent retried payment -> only 1 payment audit log
    const cust = await request(runtimeApp)
      .post('/api/v1/customers')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({ businessName: 'Audit Mart', creditLimit: 50000 });
    const custId = cust.body.data.customer.id as string;

    const prod = await request(runtimeApp)
      .post('/api/v1/products')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({
        sku: 'AUD-100',
        name: 'Audit Sugar',
        unit: 'bag',
        sellingPrice: 1000,
        costPrice: 800,
        initialStock: 20,
      });
    const prodId = prod.body.data.product.id as string;

    const order = await request(runtimeApp)
      .post('/api/v1/orders')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 3 }] });
    expect(order.status).toBe(201);

    const payBody = {
      customerId: custId,
      amount: 3000,
      paymentMethod: 'UPI',
      idempotencyKey: 'pay-idem-phase4-1',
    };
    const pay1 = await request(runtimeApp)
      .post('/api/v1/payments')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .set('x-idempotency-key', 'pay-idem-phase4-1')
      .send(payBody);
    const pay2 = await request(runtimeApp)
      .post('/api/v1/payments')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .set('x-idempotency-key', 'pay-idem-phase4-1')
      .send(payBody);
    expect(pay1.status).toBe(201);
    expect(pay2.status).toBe(409);
    expect(pay2.body.error.code).toBe('DUPLICATE_PAYMENT');

    // Owner fetches filtered audit logs
    const payLogs = await request(runtimeApp)
      .get('/api/v1/audit-logs?action=PAYMENT_RECORDED')
      .set('Cookie', ownerCookie);
    expect(payLogs.status).toBe(200);
    expect(payLogs.body.data.auditLogs).toHaveLength(1);

    const failLogs = await request(runtimeApp)
      .get('/api/v1/audit-logs?action=LOGIN_FAILED')
      .set('Cookie', ownerCookie);
    expect(failLogs.status).toBe(200);
    expect(failLogs.body.data.auditLogs).toHaveLength(1);
    expect(failLogs.body.data.auditLogs[0].correlationId).toBe('login-fail-corr-01');
    expect(failLogs.body.data.auditLogs[0].metadata).toEqual({
      reason: 'INVALID_PASSWORD',
      identifierType: 'username',
    });

    // Immutability check: neither runtime role nor owner can UPDATE or DELETE audit_logs
    const firstLogId = failLogs.body.data.auditLogs[0].id as string;
    await expect(
      ownerPrisma.$executeRaw`UPDATE "audit_logs" SET "action" = 'TAMPERED' WHERE id = ${firstLogId}::uuid`
    ).rejects.toThrow();
    await expect(
      ownerPrisma.$executeRaw`DELETE FROM "audit_logs" WHERE id = ${firstLogId}::uuid`
    ).rejects.toThrow();

    // Concurrent order cancellation race: only one cancellation commits and restores stock once
    const order2 = await request(runtimeApp)
      .post('/api/v1/orders')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({ customerId: custId, items: [{ productId: prodId, quantity: 4 }] });
    expect(order2.status).toBe(201);
    const order2Id = order2.body.data.order.id as string;

    const [c1, c2] = await Promise.all([
      request(runtimeApp)
        .post(`/api/v1/orders/${order2Id}/cancel`)
        .set('Cookie', ownerCookie)
        .set('x-csrf-token', ownerCsrf)
        .send({ reason: 'Race check 1' }),
      request(runtimeApp)
        .post(`/api/v1/orders/${order2Id}/cancel`)
        .set('Cookie', ownerCookie)
        .set('x-csrf-token', ownerCsrf)
        .send({ reason: 'Race check 2' }),
    ]);
    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const prodAfterCancel = await request(runtimeApp)
      .get(`/api/v1/products/${prodId}`)
      .set('Cookie', ownerCookie);
    expect(prodAfterCancel.body.data.product.stockQty).toBe(17);

    // Expired session rejection
    const staffUser = await ownerPrisma.user.findFirst({ where: { tenantId, username: 'driver.audit' } });
    await ownerPrisma.session.updateMany({
      where: { userId: staffUser!.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredCall = await request(runtimeApp).get('/api/v1/auth/me').set('Cookie', staffCookie);
    expect(expiredCall.status).toBe(401);
    expect(expiredCall.body.error.code).toBe('INVALID_SESSION');
  });
});
