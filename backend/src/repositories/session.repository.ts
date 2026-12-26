import type { Prisma, PrismaClient, UserRole } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface CreateSessionParams {
  userId: string;
  tenantId: string;
  tokenHash: string;
  csrfToken: string;
  userAgent?: string;
  ipAddress?: string;
  expiresAt: Date;
}

export async function createSession(prisma: DbClient, params: CreateSessionParams) {
  return prisma.session.create({
    data: {
      userId: params.userId,
      tenantId: params.tenantId,
      tokenHash: params.tokenHash,
      csrfToken: params.csrfToken,
      userAgent: params.userAgent ? params.userAgent.slice(0, 512) : null,
      ipAddress: params.ipAddress ? params.ipAddress.slice(0, 64) : null,
      expiresAt: params.expiresAt,
    },
  });
}

interface SessionLookupRow {
  session_id: string;
  tenant_id: string;
  csrf_token: string;
  last_seen_at: Date;
  user_id: string;
  user_tenant_id: string;
  username: string;
  email: string | null;
  full_name: string;
  phone: string | null;
  role: UserRole;
  staff_title: string | null;
  user_is_active: boolean;
  last_login_at: Date | null;
  user_created_at: Date;
  tenant_business_name: string;
  tenant_slug: string;
  tenant_is_active: boolean;
  tenant_created_at: Date;
}

export async function findActiveSessionByTokenHash(prisma: DbClient, tokenHash: string) {
  const rows = await prisma.$queryRaw<SessionLookupRow[]>`
    SELECT * FROM "app_auth_find_session_by_token_hash"(${tokenHash}::text)
  `;
  const row = rows[0];
  if (!row) return null;

  return {
    id: row.session_id,
    tenantId: row.tenant_id,
    csrfToken: row.csrf_token,
    lastSeenAt: new Date(row.last_seen_at),
    user: {
      id: row.user_id,
      tenantId: row.user_tenant_id,
      username: row.username,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone,
      role: row.role,
      staffTitle: row.staff_title,
      isActive: row.user_is_active,
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
      createdAt: new Date(row.user_created_at),
    },
    tenant: {
      id: row.tenant_id,
      businessName: row.tenant_business_name,
      slug: row.tenant_slug,
      isActive: row.tenant_is_active,
      createdAt: new Date(row.tenant_created_at),
    },
  };
}

export async function touchSession(prisma: DbClient, sessionId: string, tenantId: string) {
  await prisma.session.updateMany({
    where: { id: sessionId, tenantId },
    data: { lastSeenAt: new Date() },
  });
}

export async function revokeSessionById(prisma: DbClient, sessionId: string, tenantId: string) {
  await prisma.session.updateMany({
    where: { id: sessionId, tenantId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
