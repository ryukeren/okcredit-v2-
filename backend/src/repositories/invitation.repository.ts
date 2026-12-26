import type { InvitationStatus, Prisma, PrismaClient, UserRole } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface CreateInvitationRecord {
  tenantId: string;
  invitedByUserId: string;
  inviteeName: string;
  inviteeEmail?: string;
  inviteePhone?: string;
  staffTitle: string;
  tokenHash: string;
  expiresAt: Date;
}

export async function createInvitationRecord(prisma: PrismaClient, data: CreateInvitationRecord) {
  return prisma.staffInvitation.create({
    data: {
      tenantId: data.tenantId,
      invitedByUserId: data.invitedByUserId,
      inviteeName: data.inviteeName,
      inviteeEmail: data.inviteeEmail ?? null,
      inviteePhone: data.inviteePhone ?? null,
      staffTitle: data.staffTitle,
      role: 'STAFF',
      tokenHash: data.tokenHash,
      status: 'PENDING',
      expiresAt: data.expiresAt,
    },
    select: {
      id: true,
      tenantId: true,
      inviteeName: true,
      inviteeEmail: true,
      inviteePhone: true,
      staffTitle: true,
      role: true,
      status: true,
      expiresAt: true,
      createdAt: true,
    },
  });
}

export async function listInvitationsByTenant(prisma: PrismaClient, tenantId: string) {
  return prisma.staffInvitation.findMany({
    where: { tenantId },
    select: {
      id: true,
      inviteeName: true,
      inviteeEmail: true,
      inviteePhone: true,
      staffTitle: true,
      role: true,
      status: true,
      expiresAt: true,
      acceptedAt: true,
      createdAt: true,
      invitedBy: {
        select: { id: true, fullName: true, username: true },
      },
      acceptedBy: {
        select: { id: true, fullName: true, username: true, isActive: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

interface InvitationLookupRow {
  id: string;
  tenant_id: string;
  invitee_name: string;
  invitee_email: string | null;
  invitee_phone: string | null;
  staff_title: string;
  role: UserRole;
  status: InvitationStatus;
  expires_at: Date;
  tenant_business_name: string;
  tenant_slug: string;
  tenant_is_active: boolean;
  tenant_created_at: Date;
}

export async function findInvitationByTokenHash(prisma: DbClient, tokenHash: string) {
  const rows = await prisma.$queryRaw<InvitationLookupRow[]>`
    SELECT * FROM "app_auth_find_invitation_by_token_hash"(${tokenHash}::text)
  `;
  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    tenantId: row.tenant_id,
    inviteeName: row.invitee_name,
    inviteeEmail: row.invitee_email,
    inviteePhone: row.invitee_phone,
    staffTitle: row.staff_title,
    role: row.role,
    status: row.status,
    expiresAt: new Date(row.expires_at),
    tenant: {
      id: row.tenant_id,
      businessName: row.tenant_business_name,
      slug: row.tenant_slug,
      isActive: row.tenant_is_active,
      createdAt: new Date(row.tenant_created_at),
    },
  };
}

export async function revokeInvitationByIdAndTenant(
  prisma: PrismaClient,
  invitationId: string,
  tenantId: string
) {
  return prisma.staffInvitation.updateMany({
    where: { id: invitationId, tenantId, status: 'PENDING' },
    data: { status: 'REVOKED' },
  });
}

export interface AcceptInvitationParams {
  tokenHash: string;
  username: string;
  email?: string;
  phone?: string;
  fullName?: string;
  passwordHash: string;
}

export async function acceptInvitationAtomically(
  prisma: PrismaClient,
  params: AcceptInvitationParams
) {
  return prisma.$transaction(async (tx) => {
    const invitation = await tx.staffInvitation.findUnique({
      where: { tokenHash: params.tokenHash },
      include: {
        tenant: {
          select: {
            id: true,
            businessName: true,
            slug: true,
            isActive: true,
            createdAt: true,
          },
        },
      },
    });

    if (!invitation) {
      return { kind: 'INVALID_TOKEN' as const };
    }

    if (invitation.status !== 'PENDING') {
      return { kind: 'ALREADY_USED_OR_REVOKED' as const, status: invitation.status };
    }

    const now = new Date();
    if (invitation.expiresAt <= now) {
      await tx.staffInvitation.update({
        where: { id: invitation.id },
        data: { status: 'EXPIRED' },
      });
      return { kind: 'EXPIRED' as const };
    }

    if (!invitation.tenant.isActive) {
      return { kind: 'TENANT_INACTIVE' as const };
    }

    // Optimistic single-use guard inside serial/read-committed PG transaction
    const lockClaim = await tx.staffInvitation.updateMany({
      where: {
        id: invitation.id,
        status: 'PENDING',
        expiresAt: { gt: now },
      },
      data: {
        status: 'ACCEPTED',
        acceptedAt: now,
      },
    });

    if (lockClaim.count !== 1) {
      return { kind: 'ALREADY_USED_OR_REVOKED' as const, status: 'ACCEPTED' as const };
    }

    const user = await tx.user.create({
      data: {
        tenantId: invitation.tenantId,
        username: params.username,
        email: params.email ?? invitation.inviteeEmail ?? null,
        passwordHash: params.passwordHash,
        fullName: params.fullName ?? invitation.inviteeName,
        phone: params.phone ?? invitation.inviteePhone ?? null,
        role: 'STAFF',
        staffTitle: invitation.staffTitle,
        isActive: true,
      },
      select: {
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
      },
    });

    await tx.staffInvitation.update({
      where: { id: invitation.id },
      data: { acceptedByUserId: user.id },
    });

    return {
      kind: 'SUCCESS' as const,
      invitationId: invitation.id,
      user,
      tenant: invitation.tenant,
    };
  });
}
