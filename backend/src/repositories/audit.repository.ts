import { Prisma, type PrismaClient } from '@prisma/client';

export type DbClient = PrismaClient | Prisma.TransactionClient;

const SENSITIVE_KEY_REGEX =
  /password|passwd|secret|token|csrf|cookie|hash|authorization|cvv|pin|card|accountnumber|upiid/i;

function sanitizeValue(value: unknown, depth = 0): Prisma.InputJsonValue | null | undefined {
  if (depth > 3 || value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isFinite(value as number) || typeof value === 'boolean' ? value : String(value);
  }
  if (typeof value === 'string') {
    return value.length > 300 ? `${value.slice(0, 297)}...` : value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => sanitizeValue(item, depth + 1))
      .filter((item): item is Prisma.InputJsonValue => item !== undefined && item !== null);
  }
  if (typeof value === 'object') {
    const out: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_REGEX.test(k)) {
        continue;
      }
      const clean = sanitizeValue(v, depth + 1);
      if (clean !== undefined) {
        out[k] = clean;
      }
    }
    return out;
  }
  return undefined;
}

export function sanitizeAuditMetadata(
  metadata?: Record<string, unknown> | null
): Prisma.InputJsonObject | undefined {
  if (!metadata) return undefined;
  const cleaned = sanitizeValue(metadata, 0);
  if (!cleaned || typeof cleaned !== 'object' || Array.isArray(cleaned)) {
    return undefined;
  }
  const obj = cleaned as Prisma.InputJsonObject;
  return Object.keys(obj).length > 0 ? obj : undefined;
}

export interface CreateAuditLogRecord {
  tenantId: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  correlationId?: string | null;
  idempotencyKey?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown> | null;
}

export async function insertAuditLog(db: DbClient, input: CreateAuditLogRecord): Promise<void> {
  const safeMeta = sanitizeAuditMetadata(input.metadata);
  const record: Prisma.AuditLogCreateManyInput = {
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    action: input.action.slice(0, 80),
    entityType: input.entityType.slice(0, 60),
    entityId: input.entityId ? input.entityId.slice(0, 64) : null,
    correlationId: input.correlationId ? input.correlationId.slice(0, 64) : null,
    idempotencyKey: input.idempotencyKey ? input.idempotencyKey.slice(0, 128) : null,
    ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
    ...(safeMeta !== undefined ? { metadata: safeMeta } : {}),
  };

  // skipDuplicates translates to ON CONFLICT DO NOTHING so retried operations never emit duplicate logs or abort transactions
  await db.auditLog.createMany({
    data: [record],
    skipDuplicates: true,
  });
}

export interface AuditLogFilterParams {
  action?: string;
  entityType?: string;
  userId?: string;
  search?: string;
  dateFrom?: Date;
  dateTo?: Date;
  skip: number;
  limit: number;
}

export async function listAuditLogsByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: AuditLogFilterParams
) {
  const where: Prisma.AuditLogWhereInput = {
    tenantId,
    ...(params.action ? { action: params.action } : {}),
    ...(params.entityType ? { entityType: params.entityType } : {}),
    ...(params.userId ? { userId: params.userId } : {}),
    ...(params.dateFrom || params.dateTo
      ? {
          createdAt: {
            ...(params.dateFrom ? { gte: params.dateFrom } : {}),
            ...(params.dateTo ? { lte: params.dateTo } : {}),
          },
        }
      : {}),
    ...(params.search
      ? {
          OR: [
            { action: { contains: params.search, mode: 'insensitive' } },
            { entityType: { contains: params.search, mode: 'insensitive' } },
            { entityId: { contains: params.search, mode: 'insensitive' } },
            { correlationId: { contains: params.search, mode: 'insensitive' } },
            {
              user: {
                OR: [
                  { fullName: { contains: params.search, mode: 'insensitive' } },
                  { username: { contains: params.search, mode: 'insensitive' } },
                ],
              },
            },
          ],
        }
      : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: params.skip,
      take: params.limit,
      select: {
        id: true,
        tenantId: true,
        userId: true,
        action: true,
        entityType: true,
        entityId: true,
        correlationId: true,
        ipAddress: true,
        metadata: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            role: true,
          },
        },
      },
    }),
  ]);

  return { total, auditLogs: rows };
}
