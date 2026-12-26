import crypto from 'node:crypto';
import type { Prisma, PrismaClient, User } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(4).toString('hex');
  return `${base || 'wholesale'}-${suffix}`;
}

export interface CreateTenantOwnerParams {
  businessName: string;
  fullName: string;
  username: string;
  email?: string;
  phone?: string;
  passwordHash: string;
}

interface RegisterTenantOwnerRow {
  tenant_id: string;
  business_name: string;
  slug: string;
  tenant_is_active: boolean;
  tenant_created_at: Date;
  user_id: string;
  username: string;
  email: string | null;
  full_name: string;
  phone: string | null;
  role: 'OWNER' | 'STAFF';
  staff_title: string | null;
  user_is_active: boolean;
  last_login_at: Date | null;
  user_created_at: Date;
  user_updated_at: Date;
}

export async function createTenantAndOwner(
  db: DbClient,
  params: CreateTenantOwnerParams
): Promise<{
  tenant: { id: string; businessName: string; slug: string; isActive: boolean; createdAt: Date };
  user: Omit<User, 'passwordHash'>;
}> {
  const slug = slugifyBusinessName(params.businessName);
  const email = params.email ?? null;
  const phone = params.phone ?? null;

  const rows = await db.$queryRaw<RegisterTenantOwnerRow[]>`
    SELECT * FROM "app_auth_register_tenant_owner"(
      ${params.businessName}::text,
      ${slug}::text,
      ${params.fullName}::text,
      ${params.username}::text,
      ${email}::text,
      ${phone}::text,
      ${params.passwordHash}::text
    )
  `;

  const row = rows[0];
  if (!row) {
    throw new Error('Failed to create tenant and owner account.');
  }

  return {
    tenant: {
      id: row.tenant_id,
      businessName: row.business_name,
      slug: row.slug,
      isActive: row.tenant_is_active,
      createdAt: new Date(row.tenant_created_at),
    },
    user: {
      id: row.user_id,
      tenantId: row.tenant_id,
      username: row.username,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone,
      role: row.role,
      staffTitle: row.staff_title,
      isActive: row.user_is_active,
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
      createdAt: new Date(row.user_created_at),
      updatedAt: new Date(row.user_updated_at),
    },
  };
}
