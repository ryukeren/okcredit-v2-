# OkCredit v2 — Repository Cleanup & Pre-Upload Audit

**Audit Scope:** `okcredit-v2/` directory (Target remote: `https://github.com/ryukeren/okcredit-v2-.git`).
**Legacy Preservation:** Parent directory V1 Streamlit/Python files (`app.py`, `database.py`, `db.py`, `styles.py`, `fix_width.py`, `views/`, `requirements.txt`, `supabase_schema.sql`, `wholesale.db`, `.streamlit/`, V1 `README.md`, V1 `.gitignore`, and V1 `.git/`) remain completely unmodified.

---

## 1. Classification Matrix

### Category A — Required V2 Application & Infrastructure Files (Preserved)

| Path / Pattern | Purpose | Action |
|---|---|---|
| `backend/src/**` | Express API routes, controllers, services, repositories, RLS tenant context, middleware, validators | Preserved (tracked) |
| `backend/prisma/schema.prisma`, `backend/prisma/migrations/**` | Forward-only PostgreSQL schema & 5 SQL migrations (`init` through Phase 4 RLS & audit logs) | Preserved (tracked) |
| `backend/tests/**` | Vitest + Supertest integration, concurrency, financial, security & RLS test suites | Preserved (tracked) |
| `backend/package.json`, `backend/package-lock.json`, `backend/tsconfig.json`, `backend/vitest.config.ts`, `backend/eslint.config.mjs` | Backend build, lint & test tooling configs | Preserved (tracked) |
| `backend/Dockerfile`, `backend/.dockerignore` | Multi-stage backend container build (`migrator` & non-root `runner` targets) | Preserved (tracked) |
| `frontend/src/**` (excluding removed unused scaffold) | React 18 TypeScript SPA, contexts, theme tokens, API client, pages, charts & UI tests | Preserved (tracked) |
| `frontend/index.html`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/tsconfig.json`, `frontend/tailwind.config.js`, `frontend/postcss.config.js`, `frontend/vite.config.ts`, `frontend/vitest.config.ts`, `frontend/eslint.config.mjs` | Frontend build, Tailwind styling, ESLint & Vitest configuration | Preserved (tracked) |
| `docker-compose.yml` | Local isolated PostgreSQL 16 dev (`5433`) & ephemeral test (`5434`) containers + optional `app` profile | Hardened (`RUNTIME_DB_PASSWORD` parameterized) & preserved (tracked) |
| `.gitignore`, `.env.example`, `backend/.env.example`, `frontend/.env.example`, `README.md` | Git exclusion rules, safe env templates, repository documentation | Created / Updated (tracked) |
| `.github/workflows/ci.yml` | GitHub Actions CI pipeline (no auto-deploy, no production secrets) | Moved inside `okcredit-v2/.github/workflows/ci.yml` (tracked) |

### Category B — Useful Architecture, Database, Financial, Phase & Security Documentation (Organized)

All existing Phase 1–4 design, audit, schema, financial, and security docs were preserved intact and organized under categorized subdirectories with portable relative links:

| Original Path | Organized Path | Category |
|---|---|---|
| `docs/production-deployment-prep.md` | `docs/architecture/production-deployment-prep.md` | Architecture & deployment blueprint |
| `docs/legacy-database-audit.md` | `docs/database/legacy-database-audit.md` | Legacy V1 database column inventory |
| `docs/v1-v2-schema-mapping.md` | `docs/database/v1-v2-schema-mapping.md` | V1-to-V2 table & column mapping |
| `docs/prisma-schema-reference.md` | `docs/database/prisma-schema-reference.md` | Current V2 PostgreSQL schema reference |
| `docs/phase-4-security-and-readiness.md` | `docs/security/phase-4-security-and-readiness.md` | Security hardening, RLS, audit & ops runbook |
| `docs/legacy-business-logic.md` | `docs/financial/legacy-business-logic.md` | Extracted V1 wholesale rules |
| `docs/phase-3-financial-architecture.md` | `docs/financial/phase-3-financial-architecture.md` | Ledger, allocation, reversal & reconciliation specs |
| `docs/phase-2-implementation.md` | `docs/phases/phase-2-implementation.md` | Phase 2 operations documentation |
| `docs/phase-3-implementation.md` | `docs/phases/phase-3-implementation.md` | Phase 3 financial policies & walkthrough |

### Category C — Confirmed Unused Files, Build Outputs & Ignored Local Artifacts

| Item | Reason | Action Taken |
|---|---|---|
| `frontend/src/components/PlaceholderView.tsx` | Unused Phase 1 placeholder scaffold (`0` imports anywhere after Phases 2–4 implemented all views) | **Deleted** |
| Parent `../.github/workflows/okcredit-v2-ci.yml` | Phase 4G CI workflow located above `okcredit-v2/` boundary | **Moved** into `okcredit-v2/.github/workflows/ci.yml` and removed parent `.github/` |
| `backend/dist/`, `frontend/dist/`, `frontend/tsconfig.tsbuildinfo` | Generated compiler & Vite bundle caches (no hand-authored source) | Cleaned pre-verification; **strictly ignored in `.gitignore`** |
| `.env`, `backend/.env` | Local development secrets & PostgreSQL URLs | Preserved on disk for local run; **strictly ignored in `.gitignore`** |
| `backend/node_modules/`, `frontend/node_modules/` | Installed npm packages | Preserved on disk; **strictly ignored in `.gitignore`** |
| Unused Python leftovers (`*.db`, `__pycache__/`, `.streamlit/secrets.toml`) inside `okcredit-v2/` | None present inside `okcredit-v2/` | **Excluded defensively in `.gitignore`** |

### Category D — External / Parent Legacy V1 Workspace (Untouched)

| Location | Contents | Disposition |
|---|---|---|
| Parent `../` (`app.py`, `database.py`, `db.py`, `styles.py`, `fix_width.py`, `views/`, `.streamlit/`, `wholesale.db`, `requirements.txt`, `supabase_schema.sql`, `README.md`, `.gitignore`, `.git/`) | Original V1 Streamlit + Python codebase, V1 SQLite DB, and V1 Git repo (`okcredit--wholesale-system.git`) | **Left 100% untouched** per safety rules |
| Docker Volume `okcredit_v2_dev_pgdata` | Persistent local V2 development PostgreSQL data | **Left intact**; excluded from repository |

---

## 2. Dependency Audit Summary

Automated import scanning confirmed every listed production dependency in `backend/package.json` (`@prisma/client`, `argon2`, `cookie-parser`, `cors`, `dotenv`, `express`, `express-rate-limit`, `helmet`, `swagger-ui-express`, `zod`) and `frontend/package.json` (`lucide-react`, `react`, `react-dom`, `react-router-dom`) is actively imported in application source code. Zero unused runtime packages exist.

---

## 3. Secret & Credential Hygiene Findings

1. **Docker Compose Hardcoded Fallback Remediated:** `docker-compose.yml` previously contained a hardcoded runtime role password inside `RUNTIME_DATABASE_URL`; replaced with `${RUNTIME_DB_PASSWORD:?Set RUNTIME_DB_PASSWORD in .env}` so no password literal remains in tracked infrastructure manifests.
2. **Migration SQL Local Role Note:** Migration `20261222140000_phase4_security_rls_audit_indexes/migration.sql` creates local Docker role `okcredit_runtime` with an initial local placeholder password when bootstrapping locally; before production promotion on Supabase/Render, rotate it via `ALTER ROLE okcredit_runtime WITH PASSWORD '...'` as documented in `docs/architecture/production-deployment-prep.md`.
3. **Local Path Leak Remediated:** Replaced `file:///c:/Users/Administrator/...` local filesystem links in `docs/database/prisma-schema-reference.md` and `docs/phases/phase-3-implementation.md` with portable repo-relative links.
4. **Git History Check:** Parent V1 commit history contains no `.env`, `.db`, or `.streamlit/secrets.toml` commits (`database.py:390` contains only a docstring placeholder URL). `okcredit-v2/` contains zero committed history yet and will start clean when pushed to `ryukeren/okcredit-v2-.git`.
