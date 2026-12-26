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

async function registerOwner(suffix: string) {
  const res = await request(app).post('/api/v1/auth/register-owner').send({
    fullName: `Owner ${suffix}`,
    businessName: `Wholesale ${suffix}`,
    username: `owner.${suffix.toLowerCase()}`,
    password: 'StrongPassword!123',
    confirmPassword: 'StrongPassword!123',
  });
  return {
    cookie: cookieFrom(res),
    csrf: res.body.data.csrfToken as string,
    tenantId: res.body.data.tenant.id as string,
    userId: res.body.data.user.id as string,
  };
}

describe('OkCredit v2 Phase 2 — Customers, Products & Inventory', () => {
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

  it('supports Customer CRUD, validation, cross-tenant isolation, and safe deletion', async () => {
    const ownerA = await registerOwner('Alpha');
    const ownerB = await registerOwner('Beta');

    // Validation rejection
    const invalidCust = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({ businessName: 'X', creditLimit: -100 });
    expect(invalidCust.status).toBe(400);

    // Create customer in Tenant A
    const createRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({
        businessName: 'Mahalaxmi Kirana Store',
        contactPerson: 'Suresh Gupta',
        phone: '9876543210',
        city: 'Pune',
        creditLimit: 25000,
        openingBalance: 1500,
      });
    expect(createRes.status).toBe(201);
    const custId = createRes.body.data.customer.id as string;
    expect(createRes.body.data.customer.creditLimit).toBe(25000);
    expect(createRes.body.data.customer.outstandingBalance).toBe(1500);
    expect(createRes.body.data.customer.availableCredit).toBe(23500);

    // Update customer
    const updateRes = await request(app)
      .patch(`/api/v1/customers/${custId}`)
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({
        businessName: 'Mahalaxmi Kirana Mart',
        creditLimit: 30000,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.customer.businessName).toBe('Mahalaxmi Kirana Mart');
    expect(updateRes.body.data.customer.creditLimit).toBe(30000);

    // Cross-tenant prevention: Owner B cannot list, view, edit, or delete Tenant A's customer
    const listB = await request(app).get('/api/v1/customers').set('Cookie', ownerB.cookie);
    expect(listB.status).toBe(200);
    expect(listB.body.data.customers).toHaveLength(0);

    const viewB = await request(app).get(`/api/v1/customers/${custId}`).set('Cookie', ownerB.cookie);
    expect(viewB.status).toBe(404);

    const patchB = await request(app)
      .patch(`/api/v1/customers/${custId}`)
      .set('Cookie', ownerB.cookie)
      .set('x-csrf-token', ownerB.csrf)
      .send({ businessName: 'Hijacked', creditLimit: 99999 });
    expect(patchB.status).toBe(404);

    // Customer with OPENING_BALANCE ledger history cannot be hard deleted (409)
    const delWithHistory = await request(app)
      .delete(`/api/v1/customers/${custId}`)
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf);
    expect(delWithHistory.status).toBe(409);

    // Safe deletion succeeds when customer has zero financial/order history
    const emptyCustRes = await request(app)
      .post('/api/v1/customers')
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({ businessName: 'Disposable Draft Customer', creditLimit: 0, openingBalance: 0 });
    const emptyCustId = emptyCustRes.body.data.customer.id as string;

    const delA = await request(app)
      .delete(`/api/v1/customers/${emptyCustId}`)
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf);
    expect(delA.status).toBe(200);
  });

  it('supports Product CRUD, tenant-scoped SKU uniqueness, and cross-tenant isolation', async () => {
    const ownerA = await registerOwner('ProdA');
    const ownerB = await registerOwner('ProdB');

    const createA = await request(app)
      .post('/api/v1/products')
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({
        sku: 'rice-25kg',
        name: 'Basmati Rice 25kg Bag',
        category: 'Grains',
        unit: 'bag',
        sellingPrice: 2250.5,
        costPrice: 1950,
        initialStock: 40,
        minStockLevel: 10,
      });
    expect(createA.status).toBe(201);
    const prodId = createA.body.data.product.id as string;
    expect(createA.body.data.product.sku).toBe('RICE-25KG');
    expect(createA.body.data.product.stockQty).toBe(40);

    // Duplicate SKU within Tenant A rejected
    const dupA = await request(app)
      .post('/api/v1/products')
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({
        sku: 'RICE-25KG',
        name: 'Duplicate Bag',
        unit: 'bag',
        sellingPrice: 100,
        costPrice: 80,
      });
    expect(dupA.status).toBe(409);
    expect(dupA.body.error.code).toBe('DUPLICATE_SKU');

    // Same SKU in Tenant B is allowed (per-tenant isolation)
    const createB = await request(app)
      .post('/api/v1/products')
      .set('Cookie', ownerB.cookie)
      .set('x-csrf-token', ownerB.csrf)
      .send({
        sku: 'RICE-25KG',
        name: 'Tenant B Rice',
        unit: 'bag',
        sellingPrice: 2100,
        costPrice: 1800,
      });
    expect(createB.status).toBe(201);

    // Update product metadata (stock remains 40)
    const updA = await request(app)
      .patch(`/api/v1/products/${prodId}`)
      .set('Cookie', ownerA.cookie)
      .set('x-csrf-token', ownerA.csrf)
      .send({
        sku: 'RICE-25KG',
        name: 'Premium Basmati Rice 25kg',
        category: 'Grains',
        unit: 'bag',
        sellingPrice: 2300,
        costPrice: 1950,
        minStockLevel: 12,
      });
    expect(updA.status).toBe(200);
    expect(updA.body.data.product.name).toBe('Premium Basmati Rice 25kg');
    expect(updA.body.data.product.stockQty).toBe(40);

    // Tenant B cannot view or update Tenant A product
    const crossGet = await request(app).get(`/api/v1/products/${prodId}`).set('Cookie', ownerB.cookie);
    expect(crossGet.status).toBe(404);
  });

  it('tracks audited stock movements, prevents negative stock, and serializes concurrent changes', async () => {
    const owner = await registerOwner('InvOwner');

    const prodRes = await request(app)
      .post('/api/v1/products')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({
        sku: 'OIL-15L',
        name: 'Sunflower Oil Tin 15L',
        unit: 'pcs',
        sellingPrice: 2100,
        costPrice: 1850,
        initialStock: 10,
        minStockLevel: 8,
      });
    const prodId = prodRes.body.data.product.id as string;

    // Stock addition
    const addRes = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ productId: prodId, action: 'ADD', quantity: 5, notes: 'Morning supplier receipt' });
    expect(addRes.status).toBe(201);
    expect(addRes.body.data.product.stockQty).toBe(15);

    // Negative stock prevention
    const negRes = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ productId: prodId, action: 'REDUCE', quantity: 20, notes: 'Too large' });
    expect(negRes.status).toBe(400);
    expect(negRes.body.error.code).toBe('NEGATIVE_STOCK_FORBIDDEN');

    // Manual negative adjustment (-9 leaves 6, triggering low stock < 8)
    const adjRes = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Cookie', owner.cookie)
      .set('x-csrf-token', owner.csrf)
      .send({ productId: prodId, action: 'ADJUST', quantity: -9, notes: 'Damaged tin writeoff' });
    expect(adjRes.status).toBe(201);
    expect(adjRes.body.data.product.stockQty).toBe(6);
    expect(adjRes.body.data.product.isLowStock).toBe(true);

    const alertRes = await request(app)
      .get('/api/v1/inventory/alerts/low-stock')
      .set('Cookie', owner.cookie);
    expect(alertRes.status).toBe(200);
    expect(alertRes.body.data.alerts).toHaveLength(1);

    // Concurrent stock reductions: 4 parallel reductions of 2 against stock 6 -> exactly 3 succeed (6 -> 0), 1 fails
    const concurrentAttempts = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        request(app)
          .post('/api/v1/inventory/movements')
          .set('Cookie', owner.cookie)
          .set('x-csrf-token', owner.csrf)
          .send({ productId: prodId, action: 'REDUCE', quantity: 2, notes: `Concurrent #${idx}` })
      )
    );

    const successes = concurrentAttempts.filter((r) => r.status === 201);
    const rejections = concurrentAttempts.filter((r) => r.status === 400);
    expect(successes).toHaveLength(3);
    expect(rejections).toHaveLength(1);

    const detailAfter = await request(app).get(`/api/v1/products/${prodId}`).set('Cookie', owner.cookie);
    expect(detailAfter.body.data.product.stockQty).toBe(0);

    const historyRes = await request(app)
      .get(`/api/v1/inventory/movements?productId=${prodId}`)
      .set('Cookie', owner.cookie);
    expect(historyRes.status).toBe(200);
    // INITIAL_STOCK + ADD + ADJUST + 3 REDUCE = 6 movements
    expect(historyRes.body.data.movements).toHaveLength(6);
  });
});
