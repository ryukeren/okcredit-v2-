import 'dotenv/config';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';
import { sha256Hex } from '../src/utils/crypto.js';

const testDbUrl = process.env.TEST_DATABASE_URL;
if (!testDbUrl || !testDbUrl.includes('okcredit_v2_test')) {
  throw new Error(
    'Refusing to run tests without isolated TEST_DATABASE_URL pointing to okcredit_v2_test.'
  );
}

const prisma = new PrismaClient({
  datasources: {
    db: { url: testDbUrl },
  },
});

const app = createApp({ prisma, disableRateLimit: true });

async function resetTestDatabase() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "sessions", "staff_invitations", "users", "tenants" RESTART IDENTITY CASCADE;'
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

describe('OkCredit v2 Phase 1 — Auth, Sessions, RBAC, Invitations & Multi-Tenancy', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await resetTestDatabase();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  it('serves health check and OpenAPI documentation', async () => {
    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.success).toBe(true);
    expect(healthRes.body.data.database).toBe('connected');

    const docsRes = await request(app).get('/api/docs.json');
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.openapi).toBe('3.0.3');
    expect(docsRes.body.paths['/auth/register-owner']).toBeDefined();
  });

  it('registers owner atomically with Argon2id hash, HTTP-only cookie, and duplicate rejection', async () => {
    const payload = {
      fullName: 'Aarav Sharma',
      businessName: 'Sharma Wholesale Traders',
      username: 'Aarav.Sharma',
      email: 'AARAV@sharmawholesale.in',
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
    };

    const res = await request(app).post('/api/v1/auth/register-owner').send(payload);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.username).toBe('aarav.sharma');
    expect(res.body.data.user.email).toBe('aarav@sharmawholesale.in');
    expect(res.body.data.user.role).toBe('OWNER');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.tenant.businessName).toBe('Sharma Wholesale Traders');
    expect(typeof res.body.data.csrfToken).toBe('string');

    const setCookieHeader = res.headers['set-cookie'];
    const cookieStr = Array.isArray(setCookieHeader) ? setCookieHeader.join(';') : '';
    expect(cookieStr).toContain('okcredit_sid=');
    expect(cookieStr.toLowerCase()).toContain('httponly');

    // Verify Argon2id hash persisted in DB (never plaintext)
    const dbUser = await prisma.user.findUnique({ where: { username: 'aarav.sharma' } });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(dbUser!.passwordHash).not.toContain(payload.password);

    // Duplicate username must fail with 409
    const dupUsername = await request(app).post('/api/v1/auth/register-owner').send({
      ...payload,
      email: 'other@sharmawholesale.in',
    });
    expect(dupUsername.status).toBe(409);

    // Duplicate email must fail with 409
    const dupEmail = await request(app).post('/api/v1/auth/register-owner').send({
      ...payload,
      username: 'another.user',
    });
    expect(dupEmail.status).toBe(409);
  });

  it('supports login by username or email, rejects invalid credentials, enforces CSRF and logout revocation', async () => {
    await request(app).post('/api/v1/auth/register-owner').send({
      fullName: 'Meera Patel',
      businessName: 'Patel Foods',
      username: 'meera.patel',
      email: 'meera@patelfoods.in',
      password: 'Password!2026',
      confirmPassword: 'Password!2026',
    });

    // Wrong password
    const badPass = await request(app).post('/api/v1/auth/login').send({
      identifier: 'meera.patel',
      password: 'WrongPassword',
    });
    expect(badPass.status).toBe(401);

    // Unknown user
    const unknownUser = await request(app).post('/api/v1/auth/login').send({
      identifier: 'nobody.here',
      password: 'Password!2026',
    });
    expect(unknownUser.status).toBe(401);

    // Login with email
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      identifier: 'MEERA@patelfoods.in',
      password: 'Password!2026',
    });
    expect(loginRes.status).toBe(200);
    const cookie = extractSessionCookie(loginRes);
    const csrfToken = loginRes.body.data.csrfToken as string;

    // Protected route /auth/me succeeds with cookie, fails without or with invalid cookie
    const meOk = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(meOk.status).toBe(200);
    expect(meOk.body.data.user.username).toBe('meera.patel');

    const meUnauth = await request(app).get('/api/v1/auth/me');
    expect(meUnauth.status).toBe(401);

    const meBadCookie = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', 'okcredit_sid=tampered_invalid_token_value');
    expect(meBadCookie.status).toBe(401);

    // Logout without CSRF token fails 403
    const logoutNoCsrf = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(logoutNoCsrf.status).toBe(403);

    // Valid logout invalidates server session
    const logoutOk = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken);
    expect(logoutOk.status).toBe(200);

    // Reusing old cookie must now be rejected
    const meAfterLogout = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(meAfterLogout.status).toBe(401);
  });

  it('enforces single-use, time-limited staff invitations, invalid tokens, and RBAC restrictions', async () => {
    const ownerRes = await request(app).post('/api/v1/auth/register-owner').send({
      fullName: 'Vikram Singh',
      businessName: 'Singh Distributors',
      username: 'vikram.owner',
      password: 'OwnerPass!123',
      confirmPassword: 'OwnerPass!123',
    });
    const ownerCookie = extractSessionCookie(ownerRes);
    const ownerCsrf = ownerRes.body.data.csrfToken as string;
    const ownerTenantId = ownerRes.body.data.tenant.id as string;

    // Invalid invitation token check
    const badVerify = await request(app).get('/api/v1/invitations/verify/nonexistent_token_1234567890');
    expect(badVerify.status).toBe(404);

    // Owner creates invitation
    const inviteRes = await request(app)
      .post('/api/v1/invitations')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({
        inviteeName: 'Ramesh Verma',
        inviteePhone: '9876543210',
        staffTitle: 'Driver',
      });
    expect(inviteRes.status).toBe(201);
    const inviteToken = inviteRes.body.data.inviteToken as string;
    const invitationId = inviteRes.body.data.invitation.id as string;

    // Raw token must NOT be stored plaintext in DB
    const dbInvite = await prisma.staffInvitation.findUnique({ where: { id: invitationId } });
    expect(dbInvite!.tokenHash).toBe(sha256Hex(inviteToken));
    expect(dbInvite!.tokenHash).not.toBe(inviteToken);

    // Verify preview
    const verifyRes = await request(app).get(`/api/v1/invitations/verify/${inviteToken}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.businessName).toBe('Singh Distributors');

    // Accept invitation -> creates STAFF user in owner's tenant
    const acceptRes = await request(app).post('/api/v1/invitations/accept').send({
      token: inviteToken,
      username: 'ramesh.driver',
      password: 'StaffPassword!123',
      confirmPassword: 'StaffPassword!123',
    });
    expect(acceptRes.status).toBe(201);
    expect(acceptRes.body.data.user.role).toBe('STAFF');
    expect(acceptRes.body.data.tenant.id).toBe(ownerTenantId);
    const staffCookie = extractSessionCookie(acceptRes);
    const staffCsrf = acceptRes.body.data.csrfToken as string;

    // Single-use enforcement: second accept must fail
    const secondAccept = await request(app).post('/api/v1/invitations/accept').send({
      token: inviteToken,
      username: 'second.attempt',
      password: 'StaffPassword!123',
      confirmPassword: 'StaffPassword!123',
    });
    expect(secondAccept.status).toBe(409);

    // Role restriction: STAFF cannot access Owner-only endpoints
    const staffListInvites = await request(app).get('/api/v1/invitations').set('Cookie', staffCookie);
    expect(staffListInvites.status).toBe(403);

    const staffCreateInvite = await request(app)
      .post('/api/v1/invitations')
      .set('Cookie', staffCookie)
      .set('x-csrf-token', staffCsrf)
      .send({ inviteeName: 'Unauthorized', staffTitle: 'Driver' });
    expect(staffCreateInvite.status).toBe(403);

    const staffListTeam = await request(app).get('/api/v1/staff').set('Cookie', staffCookie);
    expect(staffListTeam.status).toBe(403);

    // Expired invitation test
    const expiredInviteRes = await request(app)
      .post('/api/v1/invitations')
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({ inviteeName: 'Late Joiner', staffTitle: 'Picker' });
    const expiredToken = expiredInviteRes.body.data.inviteToken as string;
    const expiredId = expiredInviteRes.body.data.invitation.id as string;

    await prisma.staffInvitation.update({
      where: { id: expiredId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const verifyExpired = await request(app).get(`/api/v1/invitations/verify/${expiredToken}`);
    expect(verifyExpired.status).toBe(400);
    expect(verifyExpired.body.error.code).toBe('INVITATION_EXPIRED');

    const acceptExpired = await request(app).post('/api/v1/invitations/accept').send({
      token: expiredToken,
      username: 'late.joiner',
      password: 'StaffPassword!123',
      confirmPassword: 'StaffPassword!123',
    });
    expect(acceptExpired.status).toBe(400);
    expect(acceptExpired.body.error.code).toBe('INVITATION_EXPIRED');
  });

  it('strictly enforces multi-tenant isolation and revokes sessions when staff is deactivated', async () => {
    // Tenant A
    const ownerARes = await request(app).post('/api/v1/auth/register-owner').send({
      fullName: 'Owner Alpha',
      businessName: 'Alpha Wholesale',
      username: 'owner.alpha',
      password: 'AlphaPassword!1',
      confirmPassword: 'AlphaPassword!1',
    });
    const cookieA = extractSessionCookie(ownerARes);
    const csrfA = ownerARes.body.data.csrfToken as string;
    const tenantAId = ownerARes.body.data.tenant.id as string;

    // Create & accept staff in Tenant A + create second pending invite in Tenant A
    const inv1 = await request(app)
      .post('/api/v1/invitations')
      .set('Cookie', cookieA)
      .set('x-csrf-token', csrfA)
      .send({ inviteeName: 'Staff Alpha', staffTitle: 'Driver' });
    const staffAcc = await request(app).post('/api/v1/invitations/accept').send({
      token: inv1.body.data.inviteToken,
      username: 'staff.alpha',
      password: 'StaffAlpha!123',
      confirmPassword: 'StaffAlpha!123',
    });
    const staffAlphaId = staffAcc.body.data.user.id as string;
    const staffAlphaCookie = extractSessionCookie(staffAcc);

    const inv2 = await request(app)
      .post('/api/v1/invitations')
      .set('Cookie', cookieA)
      .set('x-csrf-token', csrfA)
      .send({ inviteeName: 'Pending Alpha', staffTitle: 'Picker' });
    const pendingInviteAId = inv2.body.data.invitation.id as string;

    // Tenant B
    const ownerBRes = await request(app).post('/api/v1/auth/register-owner').send({
      fullName: 'Owner Beta',
      businessName: 'Beta Trading Co',
      username: 'owner.beta',
      password: 'BetaPassword!1',
      confirmPassword: 'BetaPassword!1',
    });
    const cookieB = extractSessionCookie(ownerBRes);
    const csrfB = ownerBRes.body.data.csrfToken as string;

    // Owner B cannot see Tenant A's invitations or staff
    const bInvites = await request(app).get('/api/v1/invitations').set('Cookie', cookieB);
    expect(bInvites.status).toBe(200);
    expect(bInvites.body.data.invitations).toHaveLength(0);

    const bStaff = await request(app).get('/api/v1/staff').set('Cookie', cookieB);
    expect(bStaff.status).toBe(200);
    expect(bStaff.body.data.members).toHaveLength(1);
    expect(bStaff.body.data.members[0].username).toBe('owner.beta');

    // Owner B cannot spoof Tenant A via query or body
    const spoofQuery = await request(app)
      .get(`/api/v1/staff?tenantId=${tenantAId}`)
      .set('Cookie', cookieB);
    expect(spoofQuery.status).toBe(403);
    expect(spoofQuery.body.error.code).toBe('TENANT_OVERRIDE_FORBIDDEN');

    // Owner B cannot revoke Tenant A's invitation
    const crossRevoke = await request(app)
      .post(`/api/v1/invitations/${pendingInviteAId}/revoke`)
      .set('Cookie', cookieB)
      .set('x-csrf-token', csrfB);
    expect(crossRevoke.status).toBe(404);

    // Owner B cannot deactivate Tenant A's staff
    const crossToggle = await request(app)
      .patch(`/api/v1/staff/${staffAlphaId}/status`)
      .set('Cookie', cookieB)
      .set('x-csrf-token', csrfB)
      .send({ isActive: false });
    expect(crossToggle.status).toBe(404);

    // Owner A deactivates Staff Alpha -> immediately invalidates session & blocks login
    const deactivate = await request(app)
      .patch(`/api/v1/staff/${staffAlphaId}/status`)
      .set('Cookie', cookieA)
      .set('x-csrf-token', csrfA)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.data.member.isActive).toBe(false);

    const staffMeAfterDeactivate = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', staffAlphaCookie);
    expect(staffMeAfterDeactivate.status).toBe(401);

    const staffRelogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.alpha',
      password: 'StaffAlpha!123',
    });
    expect(staffRelogin.status).toBe(403);
    expect(staffRelogin.body.error.code).toBe('ACCOUNT_INACTIVE');
  });
});
