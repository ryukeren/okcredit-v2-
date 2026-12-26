import type { Prisma, PrismaClient, UserRole } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

const safeUserSelect = {
  id: true,
  tenantId: true,
  username: true,
  email: true,
  fullName: true,
  phone: true,
  role: true,
  staffTitle: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface LoginUserRow {
  id: string;
  tenant_id: string;
  username: string;
  email: string | null;
  password_hash: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  staff_title: string | null;
  is_active: boolean;
  last_login_at: Date | null;
  created_at: Date;
  tenant_business_name: string;
  tenant_slug: string;
  tenant_is_active: boolean;
  tenant_created_at: Date;
}

export async function findAuthUserByIdentifier(prisma: DbClient, identifier: string) {
  const normalized = identifier.trim().toLowerCase();
  const rows = await prisma.$queryRaw<LoginUserRow[]>`
    SELECT * FROM "app_auth_find_user_for_login"(${normalized}::text)
  `;
  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    tenantId: row.tenant_id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    staffTitle: row.staff_title,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
    createdAt: new Date(row.created_at),
    tenant: {
      id: row.tenant_id,
      businessName: row.tenant_business_name,
      slug: row.tenant_slug,
      isActive: row.tenant_is_active,
      createdAt: new Date(row.tenant_created_at),
    },
  };
}

export async function findSafeUserByIdAndTenant(
  prisma: PrismaClient,
  userId: string,
  tenantId: string
) {
  return prisma.user.findFirst({
    where: { id: userId, tenantId },
    select: safeUserSelect,
  });
}

export async function listUsersByTenant(prisma: PrismaClient, tenantId: string, roleFilter?: UserRole) {
  return prisma.user.findMany({
    where: {
      tenantId,
      ...(roleFilter ? { role: roleFilter } : {}),
    },
    select: safeUserSelect,
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
  });
}

export async function updateLastLogin(prisma: PrismaClient, userId: string, tenantId: string) {
  await prisma.user.updateMany({
    where: { id: userId, tenantId },
    data: { lastLoginAt: new Date() },
  });
}

export async function setStaffActiveStatus(
  prisma: PrismaClient,
  targetUserId: string,
  tenantId: string,
  isActive: boolean
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.user.findFirst({
      where: { id: targetUserId, tenantId, role: 'STAFF' },
      select: safeUserSelect,
    });
    if (!existing) {
      return null;
    }

    const updated = await tx.user.update({
      where: { id: existing.id },
      data: { isActive },
      select: safeUserSelect,
    });

    if (!isActive) {
      await tx.session.updateMany({
        where: { userId: existing.id, tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return updated;
  });
}
