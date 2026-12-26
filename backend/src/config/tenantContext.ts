import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

interface TenantTxContext {
  tenantId: string;
  tx: Prisma.TransactionClient;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BASE_PRISMA_SYMBOL = Symbol('okcreditBasePrisma');

const tenantTxStorage = new AsyncLocalStorage<TenantTxContext>();

function unwrapPrisma(prisma: PrismaClient): PrismaClient {
  const maybeWrapped = prisma as unknown as { [BASE_PRISMA_SYMBOL]?: PrismaClient };
  return maybeWrapped[BASE_PRISMA_SYMBOL] ?? prisma;
}

export function getActiveTenantTx(): TenantTxContext | undefined {
  return tenantTxStorage.getStore();
}

/**
 * Wraps a PrismaClient in a lightweight Proxy that automatically routes model queries,
 * $raw queries, and $transaction calls to the active transaction-scoped client when executing
 * inside `runWithTenantTransaction` (where `SET LOCAL app.current_tenant_id` is active).
 */
export function createContextAwarePrisma(basePrisma: PrismaClient): PrismaClient {
  const rawBase = unwrapPrisma(basePrisma);
  const delegateCache = new Map<PropertyKey, unknown>();

  return new Proxy(rawBase, {
    get(target, prop, receiver) {
      if (prop === BASE_PRISMA_SYMBOL) {
        return rawBase;
      }

      if (prop === '$transaction') {
        return async (arg: unknown, opts?: unknown) => {
          const store = tenantTxStorage.getStore();
          if (store) {
            if (typeof arg === 'function') {
              return (arg as (tx: Prisma.TransactionClient) => Promise<unknown>)(store.tx);
            }
            if (Array.isArray(arg)) {
              return Promise.all(arg);
            }
          }
          return (rawBase.$transaction as (a: unknown, b?: unknown) => Promise<unknown>)(arg, opts);
        };
      }

      if (
        prop === '$queryRaw' ||
        prop === '$executeRaw' ||
        prop === '$queryRawUnsafe' ||
        prop === '$executeRawUnsafe'
      ) {
        return (...args: unknown[]) => {
          const store = tenantTxStorage.getStore();
          const execTarget = (store ? store.tx : rawBase) as unknown as Record<
            PropertyKey,
            (...a: unknown[]) => unknown
          >;
          return execTarget[prop](...args);
        };
      }

      const baseVal = Reflect.get(target, prop, receiver);
      if (
        typeof prop === 'string' &&
        !prop.startsWith('$') &&
        !prop.startsWith('_') &&
        baseVal &&
        typeof baseVal === 'object'
      ) {
        const cached = delegateCache.get(prop);
        if (cached) {
          return cached;
        }
        const delegateProxy = new Proxy(baseVal as Record<PropertyKey, unknown>, {
          get(delegateTarget, methodProp) {
            if (methodProp === 'fields') {
              return delegateTarget.fields;
            }
            const store = tenantTxStorage.getStore();
            const activeDelegate = (
              store ? (store.tx as unknown as Record<PropertyKey, unknown>)[prop] : delegateTarget
            ) as Record<PropertyKey, unknown>;
            const member = activeDelegate[methodProp];
            return typeof member === 'function' ? member.bind(activeDelegate) : member;
          },
        });
        delegateCache.set(prop, delegateProxy);
        return delegateProxy;
      }

      return typeof baseVal === 'function' ? baseVal.bind(rawBase) : baseVal;
    },
  });
}

/**
 * Executes `fn` inside a PostgreSQL transaction where `SET LOCAL app.current_tenant_id` is pinned
 * to `tenantId`. Nested invocations for the same tenant reuse the open transaction seamlessly.
 */
export async function runWithTenantTransaction<T>(
  prisma: PrismaClient,
  tenantId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  if (!UUID_REGEX.test(tenantId)) {
    throw new ForbiddenError('Invalid tenant scope identifier.', 'INVALID_TENANT_CONTEXT');
  }

  const existing = tenantTxStorage.getStore();
  if (existing) {
    if (existing.tenantId !== tenantId) {
      throw new ForbiddenError(
        'Cross-tenant transaction context switch denied.',
        'TENANT_CONTEXT_CONFLICT'
      );
    }
    return fn(existing.tx);
  }

  const base = unwrapPrisma(prisma);
  return base.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
      return tenantTxStorage.run({ tenantId, tx }, () => fn(tx));
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

/**
 * Executes an authenticated controller action inside a fail-closed PostgreSQL tenant transaction
 * so all DB operations run with `SET LOCAL app.current_tenant_id` before committing and responding.
 */
export function runTenantControllerAction<T>(
  prisma: PrismaClient,
  req: Request,
  action: (tenantId: string) => Promise<T>
): Promise<T> {
  if (!req.tenantId) {
    throw new UnauthorizedError('Active tenant context is required.', 'MISSING_TENANT_CONTEXT');
  }
  return runWithTenantTransaction(prisma, req.tenantId, () => action(req.tenantId!));
}

export function withTenantResponder<T>(
  prisma: PrismaClient,
  handler: (req: Request, res: Response) => Promise<T>
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await runTenantControllerAction(prisma, req, async () => {
        await handler(req, res);
      });
    } catch (err) {
      next(err);
    }
  };
}
