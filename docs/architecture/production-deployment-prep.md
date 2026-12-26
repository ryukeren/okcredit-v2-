# OkCredit v2 — Production Deployment Preparation Architecture (Documentation Only)

> **Phase 4 Gate Notice:** This document describes the target architecture for the separate final deployment phase. **No live Supabase, Render, or Vercel services have been created or connected yet.** Do NOT reuse the legacy V1 Supabase project (`app.py` / `database.py`).

---

## 1. Target Three-Tier Architecture

```
Browser (Desktop / Mobile)
  │  HTTPS
  ▼
Vercel (React 18 + Vite Static SPA)
  │  HTTPS + HttpOnly Cookie / Credentials + CSRF Header
  ▼
Render Web Service (Express + TypeScript API via backend/Dockerfile)
  │  TLS PostgreSQL Connection (`RUNTIME_DATABASE_URL` -> okcredit_runtime role)
  ▼
New Supabase PostgreSQL 16 Project (Migration Owner -> prisma migrate deploy; Runtime -> okcredit_runtime + FORCE RLS)
```

---

## 2. Database Tier: Brand-New Supabase PostgreSQL Project

1. **Create a new Supabase project** exclusively for OkCredit v2 (never connect to the V1 database).
2. **Role Separation:**
   - **Migration URL (`DATABASE_URL`):** Owner/migration credentials (`postgres` or dedicated migration user via direct connection port `5432`, not pooled transaction mode for DDL migrations) used ONLY during release/migration steps:
     ```bash
     npx prisma migrate deploy
     ```
   - **Application Runtime URL (`RUNTIME_DATABASE_URL`):** Uses the restricted `okcredit_runtime` non-superuser, non-table-owner role created by `20261222140000_phase4_security_rls_audit_indexes/migration.sql`. Set a strong production password immediately after initial migration:
     ```sql
     ALTER ROLE okcredit_runtime WITH PASSWORD '<strong_generated_password>';
     ```
3. **Verify RLS & Permissions Before Launch:**
   - Confirm all 15 public tables have `FORCE ROW LEVEL SECURITY` enabled (`relforcerowsecurity = true`).
   - Confirm `okcredit_runtime` has `rolsuper = false`, `rolbypassrls = false`, owns zero public tables, and holds `SELECT, INSERT` (never `UPDATE, DELETE`) on immutable ledger, payment, allocation, refund, and audit log tables.
4. **TLS Enforcement:**
   - Append `?sslmode=require` (or Supabase's recommended TLS query parameters) to both `DATABASE_URL` and `RUNTIME_DATABASE_URL`.

---

## 3. Backend Tier: Render Web Service

Deploy from `okcredit-v2/backend/Dockerfile` (`target: runner`, unprivileged `USER node`).

### Required Render Environment Variables (Never Committed to Git)
- `NODE_ENV=production`
- `PORT=4000` (or Render-injected `PORT`)
- `FRONTEND_ORIGIN=https://<your-vercel-domain>.vercel.app` (exact origin, never `*`, no trailing slash)
- `DATABASE_URL=<supabase_direct_migration_url>`
- `RUNTIME_DATABASE_URL=<supabase_okcredit_runtime_url>`
- `SESSION_COOKIE_NAME=okcredit_sid`
- `SESSION_TTL_HOURS=24`
- `SESSION_SECRET=<at_least_32_random_chars_cryptographically_generated>`
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=none` (required if frontend Vercel domain and backend Render domain are on different eTLD+1 sites; OR use `'lax'` if routed under custom subdomain e.g. `api.okcredit.yourdomain.com` & `app.okcredit.yourdomain.com`)
- `INVITE_TTL_HOURS=48`

### Release Command & Health Check
- **Pre-deploy / Release command:** `npx prisma migrate deploy` (using `DATABASE_URL`)
- **Runtime start:** `node dist/server.js` (connects via `RUNTIME_DATABASE_URL`)
- **Health Check Path:** `/api/v1/health`

---

## 4. Frontend Tier: Vercel Static Deployment

- **Root Directory:** `okcredit-v2/frontend`
- **Build Command:** `npm run build` (`tsc -b && vite build`)
- **Output Directory:** `dist`
- **SPA Routing (`vercel.json` or Vercel rewrite):** Route all non-asset client paths to `/index.html` cleanly.
- **Environment Variable:**
  - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1` (or custom subdomain API URL)
- **Browser Cookie & CORS Checklist:**
  - Verify `FRONTEND_ORIGIN` on Render matches the exact HTTPS Vercel origin.
  - Ensure `COOKIE_SECURE=true` and appropriate `COOKIE_SAME_SITE` (`lax` for shared parent domain subdomains — strongly preferred to avoid third-party cookie blocking — or `none` if separate domains).
