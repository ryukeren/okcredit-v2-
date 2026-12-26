import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from '../src/utils/crypto.js';

const testDbUrl = process.env.TEST_DATABASE_URL;
if (!testDbUrl || !testDbUrl.includes('okcredit_v2_test')) {
  throw new Error('TEST_DATABASE_URL must point to okcredit_v2_test');
}

const prisma = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
const rateLimitedApp = createApp({ prisma, disableRateLimit: false });

describe('OkCredit v2 Phase 1 — Crypto, Input Validation & Rate Limiting', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "sessions", "staff_invitations", "users", "tenants" RESTART IDENTITY CASCADE;'
    );
  });

  it('uses distinct salted Argon2id digests and generates unpredictable tokens', async () => {
    const h1 = await hashPassword('WholesalePass!2026');
    const h2 = await hashPassword('WholesalePass!2026');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h1, 'WholesalePass!2026')).toBe(true);
    expect(await verifyPassword(h1, 'WrongPass')).toBe(false);

    const t1 = generateOpaqueToken(32);
    const t2 = generateOpaqueToken(32);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(sha256Hex(t1)).toHaveLength(64);
  });

  it('rejects malformed registration payloads with 400 VALIDATION_ERROR', async () => {
    const mismatchRes = await request(rateLimitedApp).post('/api/v1/auth/register-owner').send({
      fullName: 'Test User',
      businessName: 'Test Wholesale',
      username: 'test.user',
      password: 'Password123',
      confirmPassword: 'DifferentPassword',
    });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.error.code).toBe('VALIDATION_ERROR');

    const weakPassRes = await request(rateLimitedApp).post('/api/v1/auth/register-owner').send({
      fullName: 'Test User',
      businessName: 'Test Wholesale',
      username: 'test.user2',
      password: '123',
      confirmPassword: '123',
    });
    expect(weakPassRes.status).toBe(400);
    expect(weakPassRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces login rate limiting after repeated failed attempts', async () => {
    let lastStatus = 200;
    let lastCode = '';
    for (let i = 0; i < 21; i += 1) {
      const res = await request(rateLimitedApp).post('/api/v1/auth/login').send({
        identifier: 'rate.limit.test',
        password: 'invalid-password',
      });
      lastStatus = res.status;
      lastCode = res.body?.error?.code ?? '';
      if (lastStatus === 429) break;
    }

    expect(lastStatus).toBe(429);
    expect(lastCode).toBe('RATE_LIMITED');
  }, 90000);
});
