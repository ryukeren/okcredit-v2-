import type { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { runWithTenantTransaction } from '../config/tenantContext.js';
import { createTenantAndOwner } from '../repositories/tenant.repository.js';
import { findAuthUserByIdentifier } from '../repositories/user.repository.js';
import { createSession, revokeSessionById } from '../repositories/session.repository.js';
import { AUDIT_ACTIONS, recordAuditEvent } from './audit.service.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyDummyPassword,
  verifyPassword,
} from '../utils/crypto.js';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import type { LoginInput, RegisterOwnerInput } from '../validators/auth.validators.js';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface RequestMetadata {
  userAgent?: string;
  ipAddress?: string;
  correlationId?: string;
}

function isUniqueConstraintError(err: unknown): boolean {
  const e = err as { code?: string; meta?: { code?: string } };
  return e?.code === 'P2002' || (e?.code === 'P2010' && e?.meta?.code === '23505');
}

export interface AuthSessionResult {
  rawToken: string;
  csrfToken: string;
  expiresAt: Date;
  user: {
    id: string;
    tenantId: string;
    username: string;
    email: string | null;
    fullName: string;
    phone: string | null;
    role: 'OWNER' | 'STAFF';
    staffTitle: string | null;
    isActive: boolean;
    lastLoginAt: Date | null;
    createdAt: Date;
  };
  tenant: {
    id: string;
    businessName: string;
    slug: string;
    isActive: boolean;
    createdAt: Date;
  };
}

export async function issueSessionForUser(
  prisma: DbClient,
  user: AuthSessionResult['user'],
  tenant: AuthSessionResult['tenant'],
  meta: RequestMetadata
): Promise<AuthSessionResult> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const csrfToken = generateOpaqueToken(24);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

  await createSession(prisma, {
    userId: user.id,
    tenantId: tenant.id,
    tokenHash,
    csrfToken,
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
    expiresAt,
  });

  return {
    rawToken,
    csrfToken,
    expiresAt,
    user,
    tenant,
  };
}

export async function registerOwnerAccount(
  prisma: PrismaClient,
  input: RegisterOwnerInput,
  meta: RequestMetadata
): Promise<AuthSessionResult> {
  const passwordHash = await hashPassword(input.password);

  try {
    return await prisma.$transaction(
      async (tx) => {
        const created = await createTenantAndOwner(tx, {
          businessName: input.businessName,
          fullName: input.fullName,
          username: input.username,
          email: input.email,
          phone: input.phone,
          passwordHash,
        });

        const sessionResult = await issueSessionForUser(tx, created.user, created.tenant, meta);

        await recordAuditEvent(tx, {
          tenantId: created.tenant.id,
          userId: created.user.id,
          action: AUDIT_ACTIONS.OWNER_REGISTERED,
          entityType: 'TENANT',
          entityId: created.tenant.id,
          correlationId: meta.correlationId,
          idempotencyKey: `${AUDIT_ACTIONS.OWNER_REGISTERED}:ent:${created.tenant.id}`,
          ipAddress: meta.ipAddress,
          metadata: {
            businessName: created.tenant.businessName,
            ownerUsername: created.user.username,
          },
        });

        return sessionResult;
      },
      { maxWait: 10000, timeout: 15000 }
    );
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError('Username or email is already registered.', 'DUPLICATE_ACCOUNT');
    }
    throw err;
  }
}

export async function loginWithCredentials(
  prisma: PrismaClient,
  input: LoginInput,
  meta: RequestMetadata
): Promise<AuthSessionResult> {
  const userRecord = await findAuthUserByIdentifier(prisma, input.identifier);

  if (!userRecord) {
    await verifyDummyPassword(input.password);
    throw new UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(userRecord.passwordHash, input.password);
  if (!valid) {
    // Commit failed-login audit entry separately before throwing 401
    await runWithTenantTransaction(prisma, userRecord.tenantId, (tx) =>
      recordAuditEvent(tx, {
        tenantId: userRecord.tenantId,
        userId: userRecord.id,
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        entityType: 'AUTH',
        entityId: userRecord.id,
        correlationId: meta.correlationId,
        ipAddress: meta.ipAddress,
        metadata: {
          reason: 'INVALID_PASSWORD',
          identifierType: input.identifier.includes('@') ? 'email' : 'username',
        },
      })
    );
    throw new UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
  }

  if (!userRecord.isActive) {
    await runWithTenantTransaction(prisma, userRecord.tenantId, (tx) =>
      recordAuditEvent(tx, {
        tenantId: userRecord.tenantId,
        userId: userRecord.id,
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        entityType: 'AUTH',
        entityId: userRecord.id,
        correlationId: meta.correlationId,
        ipAddress: meta.ipAddress,
        metadata: { reason: 'ACCOUNT_INACTIVE' },
      })
    );
    throw new ForbiddenError(
      'Your account has been deactivated. Contact your business owner.',
      'ACCOUNT_INACTIVE'
    );
  }

  if (!userRecord.tenant.isActive) {
    await runWithTenantTransaction(prisma, userRecord.tenantId, (tx) =>
      recordAuditEvent(tx, {
        tenantId: userRecord.tenantId,
        userId: userRecord.id,
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        entityType: 'AUTH',
        entityId: userRecord.id,
        correlationId: meta.correlationId,
        ipAddress: meta.ipAddress,
        metadata: { reason: 'TENANT_INACTIVE' },
      })
    );
    throw new ForbiddenError('This workspace is currently inactive.', 'TENANT_INACTIVE');
  }

  const now = new Date();
  const safeUser: AuthSessionResult['user'] = {
    id: userRecord.id,
    tenantId: userRecord.tenantId,
    username: userRecord.username,
    email: userRecord.email,
    fullName: userRecord.fullName,
    phone: userRecord.phone,
    role: userRecord.role,
    staffTitle: userRecord.staffTitle,
    isActive: userRecord.isActive,
    lastLoginAt: now,
    createdAt: userRecord.createdAt,
  };

  return runWithTenantTransaction(prisma, userRecord.tenantId, async (tx) => {
    await tx.user.updateMany({
      where: { id: userRecord.id, tenantId: userRecord.tenantId },
      data: { lastLoginAt: now },
    });

    const sessionResult = await issueSessionForUser(tx, safeUser, userRecord.tenant, meta);

    await recordAuditEvent(tx, {
      tenantId: userRecord.tenantId,
      userId: userRecord.id,
      action: AUDIT_ACTIONS.LOGIN_SUCCESS,
      entityType: 'AUTH',
      entityId: userRecord.id,
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      metadata: { role: userRecord.role },
    });

    return sessionResult;
  });
}

export async function logoutSession(
  prisma: PrismaClient,
  sessionId: string,
  tenantId: string,
  userId?: string,
  meta?: RequestMetadata
): Promise<void> {
  await runWithTenantTransaction(prisma, tenantId, async (tx) => {
    await revokeSessionById(tx, sessionId, tenantId);
    await recordAuditEvent(tx, {
      tenantId,
      userId: userId ?? null,
      action: AUDIT_ACTIONS.LOGOUT,
      entityType: 'AUTH',
      entityId: sessionId,
      correlationId: meta?.correlationId,
      ipAddress: meta?.ipAddress,
      metadata: { sessionId },
    });
  });
}
