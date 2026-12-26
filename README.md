# OkCredit v2 — Multi-Tenant Wholesale SaaS Platform

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

OkCredit v2 is a production-hardened, multi-tenant B2B wholesale credit, inventory, order fulfillment, delivery tracking, and financial ledger web application rebuilt from a legacy Streamlit/Python V1 prototype into a modern TypeScript full-stack SaaS architecture.

---

## 1. Problem Statement & What the Application Does

Wholesale distributors managing retailer credit on paper or spreadsheets routinely face stock overselling, inaccurate manual balance adjustments, lost payment allocations across multiple invoices, zero auditability, and cross-user data leakage.

OkCredit v2 solves this by providing isolated per-business workspaces ("tenants") with:
- **Strict multi-tenant isolation** enforced in application middleware and fail-closed PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`).
- **Transactional wholesale operations** combining credit-limit enforcement, `FOR UPDATE` row-locked stock deduction, delivery dispatch, and stock-restoring cancellation workflows.
- **Double-entry-inspired immutable financial ledger** (`OPENING_BALANCE`, `ORDER_DEBIT`, `PAYMENT_CREDIT`, `CREDIT_NOTE`, `DEBIT_ADJUSTMENT`, `REVERSAL`) with `NUMERIC(12,2)` PostgreSQL / `Prisma.Decimal` precision, multi-order & advance payment allocation, explicit cancellation settlement policies, discrepancy reconciliation, analytics charts, and append-only audit logging.

---

## 2. Key Features

- **Workspace Onboarding & RBAC:** Owner registration, Argon2id password hashing, HTTP-only server-managed sessions (`csrfToken` bound), single-use expiring staff invitations, and staff account activation/deactivation.
- **Customer & Credit Management:** Searchable/paginated customer directory, credit limit validation backed by live ledger balances, immutable opening balances, and safe deletion vs archival checks.
- **Product Catalog & Audited Inventory:** Per-tenant unique SKUs, pricing/cost tracking, configurable low-stock alerts, and transactional `stock_movements` history preventing negative stock.
- **Order Lifecycle & Deliveries:** 5-step order creation, server-recalculated totals, automatic delivery ticket creation, owner dispatch/rescheduling controls, driver mobile-ready **My Deliveries** queue (tel/Google Maps deep links + state machine), and paid-order reversal cancellation (`CREDIT_TO_BALANCE` vs `REFUND_CUSTOMER`).
- **Payments, Ledger & Reconciliation:** Cash/UPI/Bank/Cheque/Other receipts, FIFO or manual multi-order allocation, unallocated/advance customer credit pools, idempotent payment submission, chronological running-balance customer statements, and non-mutating reconciliation checks.
- **Analytics, Reporting & Security Audit Trail:** Distinction between wholesale sales value and net cash collected across KPI cards and 7 light/dark SVG charts, plus an owner-only append-only security/activity audit log viewer.

---

## 3. Roles & Permissions

| Role | Access Scope |
|---|---|
| **OWNER** | Full workspace administration: staff invitations & activation, customers, products, inventory adjustments, order creation & cancellation, delivery dispatch, payments, ledger adjustments, reconciliation, financial reports, analytics dashboard, and audit logs. |
| **STAFF** | Delivery personnel scope: workspace overview, profile settings, and their own assigned delivery queue (**My Deliveries**) with controlled delivery status transitions (`DISPATCHED` → `IN_TRANSIT` → `DELIVERED` / `FAILED`). Blocked at both API middleware and UI route guards from financial, inventory, customer admin, and audit endpoints. |

---

## 4. Technology Stack

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS 3, React Router 7, Lucide Icons, centralized light & deep-charcoal dark theme tokens
- **Backend:** Node.js, Express 4, TypeScript 5, Zod validation, Helmet CSP, CORS, Express Rate Limit, Argon2id (`argon2`), Swagger UI (`swagger-ui-express`)
- **Database:** PostgreSQL 16 (via Docker Compose) + Prisma ORM 6 (`NUMERIC(12,2)` money precision, immutability triggers, `FORCE ROW LEVEL SECURITY`)
- **Testing & Quality:** Vitest 3, Supertest, React Testing Library + `jsdom`, ESLint 9 + `typescript-eslint`, GitHub Actions CI

---

## 5. System Architecture

```text
React 18 SPA (Vite / Tailwind)
  │  HTTPS/HTTP + HttpOnly Cookie + x-csrf-token + x-request-id
  ▼
Express REST API (/api/v1/*)
  ├─ Middleware: Correlation ID -> Helmet CSP -> CORS -> CookieAuth -> TenantContext -> RBAC -> Zod Validate
  ├─ Controllers -> Services -> Repositories -> Prisma Context Proxy
  └─ Transaction Boundary: AsyncLocalStorage + `SET LOCAL app.current_tenant_id = '<uuid>'`
  ▼
PostgreSQL 16 (`okcredit_runtime` non-owner, NOBYPASSRLS role)
  ├─ `FORCE ROW LEVEL SECURITY` on `tenants` & 14 tenant-owned tables
  ├─ Narrow `SECURITY DEFINER` pre-auth resolvers (register/login/session/invite lookup)
  └─ Immutability triggers on financial ledger, payments, allocations, refunds & `audit_logs`
```

---

## 6. Project Directory Structure

```text
okcredit-v2/
├── .github/workflows/ci.yml       # Backend & Frontend CI pipeline (no auto-deploy)
├── docker-compose.yml             # Isolated postgres-dev (5433), postgres-test (5434) & optional app profile
├── .env.example                   # Combined local Docker + app environment template
├── .gitignore                     # Excludes .env, node_modules, dist, DB data & logs
├── LICENSE                        # Apache License 2.0 (Copyright 2026 Vivek Kumar Gupta)
├── README.md
├── backend/
│   ├── Dockerfile                 # Multi-stage `migrator` and non-root `runner` targets
│   ├── .dockerignore
│   ├── .env.example
│   ├── eslint.config.mjs
│   ├── package.json
│   ├── tsconfig.json
│   ├── vitest.config.ts
│   ├── prisma/
│   │   ├── schema.prisma          # 15 public tables + enums + composite indexes
│   │   └── migrations/            # 5 forward-only SQL migrations
│   ├── src/
│   │   ├── app.ts                 # Express app wiring, Swagger docs, security middleware
│   │   ├── server.ts              # Graceful HTTP server bootstrap & shutdown
│   │   ├── config/                # Zod env loader, Prisma client, AsyncLocalStorage RLS context, OpenAPI spec
│   │   ├── controllers/           # Thin HTTP request handlers + audit logging
│   │   ├── services/              # Business rules & authorization workflows
│   │   ├── repositories/          # Transaction-safe Prisma & locked raw SQL queries
│   │   ├── middleware/            # Auth, CSRF, tenant scope, RBAC, rate limit, correlation ID, error handler
│   │   ├── routes/                # Express route modules under /api/v1/*
│   │   ├── validators/            # Zod schemas stripping untrusted fields
│   │   ├── utils/                 # Crypto, cookies, money decimals, pagination, dates, error classes
│   │   └── types/                 # Express request augmentations
│   └── tests/                     # 7 Vitest + Supertest integration, concurrency & RLS test suites
├── frontend/
│   ├── .env.example
│   ├── eslint.config.mjs
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── tsconfig.json
│   ├── vite.config.ts             # Dev server on 127.0.0.1:5173 with `/api` proxy
│   ├── vitest.config.ts           # jsdom + React Testing Library setup
│   └── src/
│       ├── components/            # ThemeToggle, StatusBadge, PaginationControls, FinancialCharts, tests
│       ├── contexts/              # AuthContext & ThemeContext
│       ├── hooks/                 # useDebouncedValue
│       ├── layouts/               # Collapsible sidebar & top navigation AppShell
│       ├── pages/                 # Login, Register, Overview, Customers, Products, Inventory, Orders, Deliveries, Payments, Ledger, Statement, Outstanding, Reports, AuditLogs, Settings
│       ├── routes/                # Protected & Owner-only React Router guards
│       ├── services/              # Credentialed API client with automatic CSRF injection
│       ├── styles/                # Light/dark CSS design tokens
│       └── utils/                 # Currency/date formatting & URL-encoded tel/Maps builders
└── docs/
    ├── architecture/              # Production deployment preparation guide
    ├── database/                  # Legacy audit, V1-to-V2 mapping, Prisma schema reference
    ├── financial/                 # Business logic & Phase 3 financial invariants
    ├── phases/                    # Phase 2 & Phase 3 implementation guides
    ├── security/                  # Phase 4 security, RLS, audit & ops guide
    └── repository-cleanup-audit.md
```

---

## 7. Application Screenshots

*Phase 4 full-suite browser screenshots have not been captured and committed yet. Place verified desktop/mobile captures (Light & Dark modes) under `docs/screenshots/` before final release.*

- Login & Owner Registration *(Placeholder — Pending Phase 4 QA Capture)*
- Overview Analytics Dashboard — Light & Dark Modes *(Placeholder — Pending)*
- Customers, Products & Inventory *(Placeholder — Pending)*
- Orders & Staff Deliveries *(Placeholder — Pending)*
- Payments, Customer Statement & Financial Reports *(Placeholder — Pending)*
- Security Audit Logs *(Placeholder — Pending)*

---

## 8. Local Setup, Docker & Running the Application

### Prerequisites
- **Node.js** `22.x` (matches Dockerfile and GitHub Actions CI) and **npm** `10+`
- **Docker** / **Docker Desktop** with Docker Compose v2

### 1. Environment Configuration
Create local `.env` files from the provided templates (never commit populated `.env` files):
```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```
Populate `DEV_DB_PASSWORD`, `TEST_DB_PASSWORD`, `RUNTIME_DB_PASSWORD`, and a strong `SESSION_SECRET` (`>= 32` characters) in `.env` and `backend/.env`.

### 2. Start Isolated PostgreSQL Containers
From `okcredit-v2/`:
```bash
docker compose up -d --wait
```
- `okcredit-v2-postgres-dev` listens strictly on `127.0.0.1:5433` with persistent named volume `okcredit_v2_dev_pgdata`.
- `okcredit-v2-postgres-test` listens strictly on `127.0.0.1:5434` using ephemeral `tmpfs` storage for automated tests.

### 3. Install Dependencies & Apply Migrations
```bash
# Backend
cd backend
npm install
npx prisma validate
npx prisma migrate deploy
npx prisma generate

# Frontend
cd ../frontend
npm install
```

### 4. Run Backend & Frontend Locally
```bash
# Terminal 1 — Backend (http://127.0.0.1:4000)
cd backend
npm run dev          # Hot-reload watch mode (`tsx watch src/server.ts`)
# OR production-like compiled execution:
npm run build
npm run start        # `node dist/server.js`

# Terminal 2 — Frontend (http://127.0.0.1:5173)
cd frontend
npm run dev          # `vite --host 127.0.0.1 --port 5173`
```

Optional full-backend Docker Compose profile:
```bash
docker compose --profile app up -d --build
```

---

## 9. Testing, Linting & API Documentation

All automated backend tests run exclusively against `okcredit_v2_test` (`TEST_DATABASE_URL` / `RUNTIME_TEST_DATABASE_URL`) — make sure migrations have been deployed to the test container first (`$env:DATABASE_URL=$env:TEST_DATABASE_URL; npx prisma migrate deploy` on PowerShell or `DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy` on Bash).

```bash
# Backend verification (from backend/)
npm run lint         # ESLint (`eslint src`)
npm run build        # TypeScript strict compile (`tsc -p tsconfig.json`)
npm test             # Vitest + Supertest + PostgreSQL RLS suite (`vitest run`)

# Frontend verification (from frontend/)
npm run lint         # ESLint + React Hooks checks (`eslint src`)
npm run build        # TypeScript check + Vite bundle (`tsc -b && vite build`)
npm test             # Vitest + React Testing Library (`vitest run`)
```

- **Swagger UI:** `http://127.0.0.1:4000/api/docs`
- **OpenAPI 3.0.3 JSON:** `http://127.0.0.1:4000/api/docs.json`
- **Specification source:** [`backend/src/config/openapi.ts`](backend/src/config/openapi.ts)

---

## 10. Security, Multi-Tenancy & Financial Architecture

- **Authentication & Sessions:** Passwords hashed with Argon2id; opaque 256-bit session tokens stored only as SHA-256 hashes; `HttpOnly` + `SameSite` cookies paired with `x-csrf-token` validation on state-changing routes; rate limiting on login, registration, and invitation verification.
- **Fail-Closed Multi-Tenancy:** Every tenant request enters `runTenantControllerAction`, wrapping database work inside an `AsyncLocalStorage` transaction that sets `SET LOCAL app.current_tenant_id` for the restricted `okcredit_runtime` role (`NOSUPERUSER`, `NOBYPASSRLS`, non-owner). See [`docs/security/phase-4-security-and-readiness.md`](docs/security/phase-4-security-and-readiness.md).
- **Financial Ledger & Payments:** All amounts use PostgreSQL `NUMERIC(12,2)` and `Prisma.Decimal`. Database triggers reject `UPDATE`/`DELETE` on `customer_ledger_entries`, `payments`, `payment_allocations`, `payment_refunds`, and `audit_logs`. See [`docs/financial/phase-3-financial-architecture.md`](docs/financial/phase-3-financial-architecture.md).

---

## 11. Development Status, Known Limitations & Future Deployment

- **Current Status:** Phases 1–3 complete; Phase 4 local security, PostgreSQL RLS, audit logging, Docker & CI preparation implemented and undergoing pre-release verification. **Not publicly deployed yet.**
- **Known Limitations:**
  - Dedicated Playwright end-to-end browser suite and desktop/mobile QA screenshot archive are pending final visual pass.
  - Local migration `20261222140000_phase4_security_rls_audit_indexes` uses a local dev password for `okcredit_runtime` that must be rotated before connecting a live database.
  - Search queries rely on PostgreSQL `ILIKE` + composite B-tree indexes (pg_trgm full-text ranking deferred).
- **Planned Production Deployment Architecture (Future Phase):**
  - **Frontend:** Vercel (`frontend/` static SPA)
  - **Backend:** Render Web Service (`backend/Dockerfile` non-root `runner`)
  - **Database:** Brand-new Supabase PostgreSQL 16 project (isolated from legacy V1)
  - Details in [`docs/architecture/production-deployment-prep.md`](docs/architecture/production-deployment-prep.md).

---

## 12. Contributing & Documentation Index

1. Never commit `.env` files, database dumps, or local build directories (`dist/`, `node_modules/`).
2. All schema changes must use forward-only Prisma migrations (`npx prisma migrate deploy`); never drop or edit historical migrations.
3. Run `npm run lint`, `npm run build`, and `npm test` in both `backend/` and `frontend/` before pushing.

- [Repository Cleanup Audit](docs/repository-cleanup-audit.md)
- [Schema Reference](docs/database/prisma-schema-reference.md) | [Legacy DB Audit](docs/database/legacy-database-audit.md) | [V1-to-V2 Mapping](docs/database/v1-v2-schema-mapping.md)
- [Financial Architecture](docs/financial/phase-3-financial-architecture.md) | [Legacy Business Logic](docs/financial/legacy-business-logic.md)
- [Security, RLS & Operations Guide](docs/security/phase-4-security-and-readiness.md) | [Future Deployment Prep](docs/architecture/production-deployment-prep.md)
- [Phase 2 Notes](docs/phases/phase-2-implementation.md) | [Phase 3 Notes](docs/phases/phase-3-implementation.md)

---

## 13. License

This project is licensed under the **Apache License, Version 2.0** (`Apache-2.0`) — Copyright 2026 Vivek Kumar Gupta. See [`LICENSE`](LICENSE) for the full terms and conditions.
