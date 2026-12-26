# OkCredit v2 — Phase 4: Production Readiness, Security, RLS, Audit & Operations Guide

## 1. Security Hardening (Phase 4A)

1. **Environment Validation (`backend/src/config/env.ts`):**
   - Fixed `COOKIE_SECURE` optional boolean parsing so leaving it unset in `NODE_ENV=production` preserves `undefined` and activates `Secure` cookies automatically rather than coercing to `false`.
   - Enforced `SESSION_SECRET` minimum 32-character non-default strength in `NODE_ENV=production`.
   - Forbidden wildcard `FRONTEND_ORIGIN=*` in production and invalidated invalid `COOKIE_SAME_SITE=none` + `COOKIE_SECURE=false` combinations.
   - Added `RUNTIME_DATABASE_URL` and `RUNTIME_TEST_DATABASE_URL` to separate migration ownership from runtime execution.
2. **Centralized Cookie Utility (`backend/src/utils/cookies.ts`):**
   - Unified cookie creation (`setSessionCookie`) and clearing (`clearSessionCookie`) with consistent `httpOnly`, `secure`, `sameSite`, and `path: '/'` flags across login, owner registration, logout, and invitation acceptance.
3. **Request Correlation, Headers & CSP (`backend/src/app.ts`, `middleware/correlation.middleware.ts`, `middleware/error.middleware.ts`):**
   - Attached sanitized `X-Request-Id` (`req.correlationId`) to responses, audit logs, and non-sensitive error summaries.
   - Enabled strict API Content Security Policy (`default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`), HSTS in production, `referrerPolicy: 'no-referrer'`, and disabled `X-Powered-By`. Scoped relaxed inline CSP strictly to `/api/docs`.
   - Enforced exact origin normalization in CORS and allowed `x-csrf-token`, `x-idempotency-key`, `x-request-id`.
4. **Endpoint Validation & Brute-Force Protection:**
   - Added rate limiting to `GET /api/v1/invitations/verify/:token` and `POST /api/v1/invitations/accept`.
   - Applied `parseUuidParam` on `PATCH /api/v1/staff/:id/status` and `POST /api/v1/invitations/:id/revoke` plus invitation token format checks.

---

## 2. Fail-Closed PostgreSQL Row-Level Security (Phase 4B)

- **Role Separation:** Migration role (`okcredit_dev` / `okcredit_test` / migration user) owns all tables and executes `prisma migrate deploy`. Runtime application traffic connects via `okcredit_runtime` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`).
- **Least-Privilege Grants:**
  - `okcredit_runtime` holds zero privileges on `PUBLIC`, zero ownership of public tables, only `SELECT, INSERT` (no `UPDATE`/`DELETE`) on `customer_ledger_entries`, `payments`, `payment_allocations`, `payment_refunds`, and `audit_logs`, and cannot write `_prisma_migrations` or directly `INSERT` into `tenants`.
- **Fail-Closed Policies (`FORCE ROW LEVEL SECURITY`):**
  - Enabled and forced on `tenants` and all 14 tenant-owned tables (`users`, `sessions`, `staff_invitations`, `customers`, `products`, `stock_movements`, `orders`, `order_items`, `deliveries`, `customer_ledger_entries`, `payments`, `payment_allocations`, `payment_refunds`, `audit_logs`).
  - Policies require `"tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), '')` (`"id"::text = ...` on `tenants`). Missing or empty context denies all reads and writes.
- **Transaction-Local Tenant Context (`backend/src/config/tenantContext.ts`):**
  - All authenticated endpoints execute inside `runTenantControllerAction` / `runWithTenantTransaction`, executing `SELECT set_config('app.current_tenant_id', tenantId, true)` at transaction start while routing Prisma delegates cleanly through `AsyncLocalStorage` before committing and sending the HTTP response.
- **Pre-Auth `SECURITY DEFINER` Functions:**
  - Four strictly scoped functions (`app_auth_register_tenant_owner`, `app_auth_find_user_for_login`, `app_auth_find_session_by_token_hash`, `app_auth_find_invitation_by_token_hash`) allow pre-tenant login/session/invite verification with `SET search_path = public, pg_temp` and minimal grants while keeping arbitrary table scans blocked.

---

## 3. Append-Only Audit Logging (Phase 4C)

- Table `audit_logs` stores `id`, `tenant_id`, `user_id`, `action`, `entity_type`, `entity_id`, `correlation_id`, `idempotency_key`, `ip_address`, safe JSONB `metadata`, and `created_at`.
- Protected at both privilege level (no `UPDATE`/`DELETE` grants to `okcredit_runtime`) and DB trigger level (`trg_immutable_audit_logs` -> `prevent_audit_log_mutation`).
- `sanitizeAuditMetadata` recursively strips password/token/secret/hash/credential keys before persistence.
- `insertAuditLog` uses `skipDuplicates: true` against `UNIQUE(tenant_id, idempotency_key)` so retried idempotent API requests never record duplicate entries.
- Owner-only `GET /api/v1/audit-logs` endpoint and `/audit-logs` frontend page provide server-side pagination plus filters for search, action, entity type, user, and date range.

---

## 4. Performance & Scalability (Phase 4E)

- Added composite PostgreSQL indexes across `customers`, `products`, `orders`, `deliveries`, `payments`, `customer_ledger_entries`, and `audit_logs` matching filter + sort query plans.
- Server-side pagination (`skip`/`take`) enforced across all 7 primary tables; batched `include` and financial map aggregation eliminate N+1 queries.
- Throttled session `lastSeenAt` writes (`>60s` staleness threshold) inside tenant-scoped transactions.
- Added `useDebouncedValue` (250ms) on search-as-you-type frontend tables (`CustomersPage`, `ProductsPage`, `AuditLogsPage`).

---

## 5. Docker, Backup/Restore & Troubleshooting (Phase 4F & 4I)

### Local Docker Commands
```bash
cd okcredit-v2

# Start isolated PostgreSQL dev (127.0.0.1:5433) and ephemeral test (127.0.0.1:5434)
docker compose up -d --wait

# Optional: build and start containerized backend + migration runner (`app` profile)
docker compose --profile app up -d --build

# Graceful shutdown preserving okcredit_v2_dev_pgdata volume
docker compose down
```

### Backup & Restore (`okcredit_v2_dev`)
```bash
# Create compressed logical backup from persistent dev container
docker exec okcredit-v2-postgres-dev pg_dump -U okcredit_dev -Fc okcredit_v2_dev > okcredit_v2_dev_backup.dump

# Restore into an empty target database
docker exec -i okcredit-v2-postgres-dev pg_restore -U okcredit_dev -d okcredit_v2_dev --clean --if-exists < okcredit_v2_dev_backup.dump
```

### Troubleshooting
- **Windows `EPERM` on `npx prisma generate`:** Stop any running `node dist/server.js` process before regenerating Prisma Client because Windows locks `query_engine-windows.dll.node` while in use.
- **Permission denied on `audit_logs` / `42501` RLS errors in custom scripts:** Ensure `DATABASE_URL` (migration owner) is used for migrations/maintenance and `runWithTenantTransaction` (`SET LOCAL app.current_tenant_id`) wraps any query executed via `RUNTIME_DATABASE_URL` (`okcredit_runtime`).
- **Stale Prisma types after schema changes:** Run `npx prisma validate && npx prisma generate && npm run build`.
