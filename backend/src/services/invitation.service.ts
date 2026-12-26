import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { runWithTenantTransaction } from '../config/tenantContext.js';
import { AUDIT_ACTIONS, recordAuditEvent } from './audit.service.js';
import {
  acceptInvitationAtomically,
  createInvitationRecord,
  findInvitationByTokenHash,
  listInvitationsByTenant,
  revokeInvitationByIdAndTenant,
} from '../repositories/invitation.repository.js';
import { generateOpaqueToken, hashPassword, sha256Hex } from '../utils/crypto.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import type {
  AcceptInvitationInput,
  CreateInvitationInput,
} from '../validators/invitation.validators.js';
import { issueSessionForUser, type AuthSessionResult, type RequestMetadata } from './auth.service.js';

export async function createStaffInvitation(
  prisma: PrismaClient,
  tenantId: string,
  ownerUserId: string,
  input: CreateInvitationInput
) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const ttlHours = input.expiresInHours ?? env.INVITE_TTL_HOURS;
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  const record = await createInvitationRecord(prisma, {
    tenantId,
    invitedByUserId: ownerUserId,
    inviteeName: input.inviteeName,
    inviteeEmail: input.inviteeEmail,
    inviteePhone: input.inviteePhone,
    staffTitle: input.staffTitle,
    tokenHash,
    expiresAt,
  });

  // Raw token is returned ONCE to the owner at creation time and never persisted in plaintext
  return {
    invitation: record,
    inviteToken: rawToken,
  };
}

export async function getTenantInvitations(prisma: PrismaClient, tenantId: string) {
  const rows = await listInvitationsByTenant(prisma, tenantId);
  const now = new Date();
  return rows.map((row) => ({
    ...row,
    effectiveStatus:
      row.status === 'PENDING' && row.expiresAt <= now ? ('EXPIRED' as const) : row.status,
  }));
}

export async function revokeTenantInvitation(
  prisma: PrismaClient,
  invitationId: string,
  tenantId: string
) {
  const result = await revokeInvitationByIdAndTenant(prisma, invitationId, tenantId);
  if (result.count === 0) {
    throw new NotFoundError('Pending invitation not found for this workspace.', 'INVITATION_NOT_FOUND');
  }
}

export async function previewInvitationToken(prisma: PrismaClient, rawToken: string) {
  if (!rawToken || rawToken.trim().length < 16) {
    throw new BadRequestError('Invalid invitation token.', 'INVALID_INVITATION_TOKEN');
  }

  const tokenHash = sha256Hex(rawToken.trim());
  const invitation = await findInvitationByTokenHash(prisma, tokenHash);

  if (!invitation) {
    throw new NotFoundError('Invitation token is invalid or does not exist.', 'INVITATION_NOT_FOUND');
  }

  if (invitation.status !== 'PENDING') {
    throw new BadRequestError(
      `This invitation has already been ${invitation.status.toLowerCase()}.`,
      'INVITATION_UNAVAILABLE'
    );
  }

  if (invitation.expiresAt <= new Date()) {
    throw new BadRequestError('This invitation has expired.', 'INVITATION_EXPIRED');
  }

  return {
    businessName: invitation.tenant.businessName,
    inviteeName: invitation.inviteeName,
    inviteeEmail: invitation.inviteeEmail,
    inviteePhone: invitation.inviteePhone,
    staffTitle: invitation.staffTitle,
    expiresAt: invitation.expiresAt,
  };
}

export async function acceptStaffInvitation(
  prisma: PrismaClient,
  input: AcceptInvitationInput,
  meta: RequestMetadata
): Promise<AuthSessionResult> {
  const tokenHash = sha256Hex(input.token);
  const preLookup = await findInvitationByTokenHash(prisma, tokenHash);
  if (!preLookup) {
    throw new NotFoundError('Invitation token is invalid.', 'INVALID_INVITATION_TOKEN');
  }

  const passwordHash = await hashPassword(input.password);

  let outcome;
  try {
    outcome = await runWithTenantTransaction(prisma, preLookup.tenantId, async (tx) => {
      const result = await acceptInvitationAtomically(prisma, {
        tokenHash,
        username: input.username,
        email: input.email,
        phone: input.phone,
        fullName: input.fullName,
        passwordHash,
      });

      if (result.kind !== 'SUCCESS') {
        return { kind: 'NON_SUCCESS' as const, result };
      }

      const sessionResult = await issueSessionForUser(tx, result.user, result.tenant, meta);

      await recordAuditEvent(tx, {
        tenantId: result.tenant.id,
        userId: result.user.id,
        action: AUDIT_ACTIONS.INVITATION_ACCEPTED,
        entityType: 'INVITATION',
        entityId: result.invitationId,
        correlationId: meta.correlationId,
        idempotencyKey: `${AUDIT_ACTIONS.INVITATION_ACCEPTED}:ent:${result.invitationId}`,
        ipAddress: meta.ipAddress,
        metadata: {
          staffUsername: result.user.username,
          staffTitle: result.user.staffTitle,
        },
      });

      return { kind: 'SUCCESS' as const, sessionResult };
    });
  } catch (err: unknown) {
    const e = err as { code?: string; meta?: { code?: string } };
    if (e?.code === 'P2002' || (e?.code === 'P2010' && e?.meta?.code === '23505')) {
      throw new ConflictError('Username or email is already registered.', 'DUPLICATE_ACCOUNT');
    }
    throw err;
  }

  if (outcome.kind === 'NON_SUCCESS') {
    const { result } = outcome;
    if (result.kind === 'INVALID_TOKEN') {
      throw new NotFoundError('Invitation token is invalid.', 'INVALID_INVITATION_TOKEN');
    }
    if (result.kind === 'EXPIRED') {
      throw new BadRequestError('This invitation has expired.', 'INVITATION_EXPIRED');
    }
    if (result.kind === 'ALREADY_USED_OR_REVOKED') {
      throw new ConflictError(
        `This invitation has already been ${result.status.toLowerCase()}.`,
        'INVITATION_ALREADY_USED'
      );
    }
    if (result.kind === 'TENANT_INACTIVE') {
      throw new BadRequestError('This workspace is inactive.', 'TENANT_INACTIVE');
    }
    throw new BadRequestError('Unable to accept invitation.', 'INVITATION_ERROR');
  }

  return outcome.sessionResult;
}
