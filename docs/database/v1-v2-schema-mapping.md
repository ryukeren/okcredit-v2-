# V1-to-V2 Database Schema Mapping & Migration Design

> **Purpose:** Define the complete migration blueprint from OkCredit V1 (`supabase_schema.sql` / `db.py`) to OkCredit V2 (PostgreSQL + Prisma ORM), ensuring strict multi-tenancy, secure authentication, and sound financial accounting across all 4 phases.
>
> **Phase 1 Authorization Boundary:** Only Phase 1 tables (`tenants`, `users`, `sessions`, `staff_invitations`) are authorized for Prisma migration and implementation right now. Phase 2–4 tables are designed here for complete end-to-end schema consistency and future migration readiness.

---

## 1. High-Level Table Classification Matrix

| V1 Table | Classification | V2 Target Table(s) | Target Phase | Summary of Change |
|---|---|---|---|---|
| `users` | **Split & Modify** | `tenants`, `users`, `sessions` | **Phase 1** | Separate business workspace (`tenants`) from user identity (`users`); replace SHA-256 with Argon2id; introduce server-managed `sessions`; replace `owner_id` self-FK with `tenant_id`. |
| `workers` | **Split & Replace** | `staff_invitations`, `users` (staff fields), *(optional Phase 2 `staff_profiles`)* | **Phase 1** (invites/staff role) & **Phase 2** (ops profile) | Decouple invite tokens into `staff_invitations` (hashed, single-use, expiring); represent staff accounts directly in `users` (`role = 'STAFF'`, `tenant_id`, `is_active`, `phone`, `staff_role`). |
| `customers` | **Modify** | `customers` | **Phase 2** | Rename `owner_id` → `tenant_id`; `REAL` → `NUMERIC(12,2)`; add `is_active`, `updated_at`; make `current_balance` cached/reconciled from immutable `customer_ledger`. |
| `inventory` | **Split & Modify** | `products`, `stock_movements` | **Phase 2** | Rename `inventory` → `products`; `owner_id` → `tenant_id`; `REAL` → `NUMERIC(12,2)`; enforce `UNIQUE(tenant_id, sku)`; add append-only `stock_movements` log. |
| `orders` | **Modify** | `orders` | **Phase 2** | Rename `owner_id` → `tenant_id`; add `order_number`, `paid_amount`, `due_amount`, `updated_at`; `REAL` → `NUMERIC(12,2)`; make `customer_id NOT NULL` (`ON DELETE RESTRICT`). |
| `order_items` | **Modify** | `order_items` | **Phase 2** | Rename `item_id` → `product_id`, `price_at_order` → `unit_price`; add `tenant_id`, `line_total`; `REAL` → `NUMERIC(12,2)`; `ON DELETE RESTRICT` on `product_id`. |
| `deliveries` | **Modify** | `deliveries` | **Phase 2** | Add `tenant_id`, `scheduled_at`, `completed_at`, `failure_reason`, `updated_at`; replace `worker_id` (FK to `workers`) with nullable `assigned_staff_id` (FK to `users.id`); `UNIQUE(order_id)` or explicit dispatch history. |
| `payment_history` | **Replace & Expand** | `payments`, `payment_allocations`, `customer_ledger` | **Phase 3** | Replace ad-hoc `payment_history` with immutable `payments`, explicit `payment_allocations` (linking payments to orders), and double-entry/immutable `customer_ledger` (`DEBIT`/`CREDIT`/`ADJUSTMENT`). |
| *(None in V1)* | **Newly Introduce** | `audit_logs` | **Phase 4** | Immutable security and business audit trail (`actor_user_id`, `tenant_id`, `action`, `entity_type`, `entity_id`, `metadata`, `ip_address`). |

---

## 2. Phase 1 Entities (Authorized for Implementation)

### 2.1 `tenants` *(Newly Introduced)*
Represents a distinct wholesale business workspace. Every owner registration creates one tenant atomically.
- `id` (`UUID` PK, `gen_random_uuid()`)
- `business_name` (`VARCHAR(160)` NOT NULL)
- `slug` (`VARCHAR(160)` UNIQUE NOT NULL)
- `is_active` (`BOOLEAN` NOT NULL DEFAULT `true`)
- `created_at` (`TIMESTAMPTZ` NOT NULL DEFAULT `now()`)
- `updated_at` (`TIMESTAMPTZ` NOT NULL)
- **Indexes:** `UNIQUE(slug)`, index on `is_active`.

### 2.2 `users` *(Modified from V1 `users` + staff attributes)*
Every user belongs to exactly one `tenants` row via `tenant_id`.
- `id` (`UUID` PK, `gen_random_uuid()`)
- `tenant_id` (`UUID` NOT NULL FK → `tenants(id)` `ON DELETE CASCADE`)
- `username` (`VARCHAR(80)` UNIQUE NOT NULL, normalized lowercase)
- `email` (`VARCHAR(255)` UNIQUE Nullable — allows login by username or email)
- `password_hash` (`TEXT` NOT NULL — Argon2id hash; never plaintext/SHA-256)
- `full_name` (`VARCHAR(120)` NOT NULL)
- `phone` (`VARCHAR(32)` Nullable)
- `role` (`UserRole` enum: `'OWNER' | 'STAFF'`, NOT NULL)
- `staff_title` (`VARCHAR(60)` Nullable — e.g., `'Driver'`, `'Picker'`, `'Manager'`)
- `is_active` (`BOOLEAN` NOT NULL DEFAULT `true` — enforced on login & session checks)
- `last_login_at` (`TIMESTAMPTZ` Nullable)
- `created_at` (`TIMESTAMPTZ` NOT NULL DEFAULT `now()`)
- `updated_at` (`TIMESTAMPTZ` NOT NULL)
- **Indexes:** `UNIQUE(username)`, `UNIQUE(email)` (where not null), `INDEX(tenant_id)`, `INDEX(tenant_id, role, is_active)`.

### 2.3 `sessions` *(Newly Introduced)*
Server-managed authentication sessions linked to HTTP-only cookie tokens. Raw tokens are never stored in DB—only their cryptographic SHA-256 digest.
- `id` (`UUID` PK, `gen_random_uuid()`)
- `user_id` (`UUID` NOT NULL FK → `users(id)` `ON DELETE CASCADE`)
- `tenant_id` (`UUID` NOT NULL FK → `tenants(id)` `ON DELETE CASCADE`)
- `token_hash` (`CHAR(64)` UNIQUE NOT NULL — SHA-256 hex of opaque random token)
- `csrf_token` (`CHAR(64)` NOT NULL)
- `user_agent` (`VARCHAR(512)` Nullable)
- `ip_address` (`VARCHAR(64)` Nullable)
- `expires_at` (`TIMESTAMPTZ` NOT NULL)
- `revoked_at` (`TIMESTAMPTZ` Nullable)
- `created_at` (`TIMESTAMPTZ` NOT NULL DEFAULT `now()`)
- `last_seen_at` (`TIMESTAMPTZ` NOT NULL DEFAULT `now()`)
- **Indexes:** `UNIQUE(token_hash)`, `INDEX(user_id)`, `INDEX(tenant_id)`, `INDEX(expires_at)`.

### 2.4 `staff_invitations` *(Split from V1 `workers`)*
Replaces static reusable `WK-XXXXXX` codes with cryptographically random, single-use, time-limited invitation tokens.
- `id` (`UUID` PK, `gen_random_uuid()`)
- `tenant_id` (`UUID` NOT NULL FK → `tenants(id)` `ON DELETE CASCADE`)
- `invited_by_user_id` (`UUID` NOT NULL FK → `users(id)` `ON DELETE RESTRICT`)
- `accepted_by_user_id` (`UUID` Nullable UNIQUE FK → `users(id)` `ON DELETE SET NULL`)
- `invitee_name` (`VARCHAR(120)` NOT NULL)
- `invitee_email` (`VARCHAR(255)` Nullable)
- `invitee_phone` (`VARCHAR(32)` Nullable)
- `staff_title` (`VARCHAR(60)` NOT NULL DEFAULT `'Driver'`)
- `role` (`UserRole` enum NOT NULL DEFAULT `'STAFF'`)
- `token_hash` (`CHAR(64)` UNIQUE NOT NULL — SHA-256 digest of secret invite token)
- `status` (`InvitationStatus` enum: `'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED'`, NOT NULL DEFAULT `'PENDING'`)
- `expires_at` (`TIMESTAMPTZ` NOT NULL)
- `accepted_at` (`TIMESTAMPTZ` Nullable)
- `created_at` (`TIMESTAMPTZ` NOT NULL DEFAULT `now()`)
- `updated_at` (`TIMESTAMPTZ` NOT NULL)
- **Indexes:** `UNIQUE(token_hash)`, `INDEX(tenant_id, status)`, `INDEX(expires_at)`.

---

## 3. Column-by-Column V1 → V2 Mapping

### 3.1 V1 `users` → V2 `users` + `tenants` + `sessions`
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `users.id` | **Modify** | `users.id` (`UUID` PK) | Upgrade sequential integer IDs to non-enumerable UUIDs (prevent IDOR enumeration across tenants). |
| `users.username` | **Modify** | `users.username` (`VARCHAR(80)` UNIQUE) | Normalize casing; keep unique login identifier alongside optional `email`. |
| `users.password` | **Replace** | `users.password_hash` (`TEXT`) | Replace unsalted SHA-256 with **Argon2id** (`argon2`). |
| `users.role` | **Modify** | `users.role` (`UserRole`: `OWNER` / `STAFF`) | Rename `'worker'` → `'STAFF'` using strict enum instead of free-text string. |
| `users.full_name` | **Modify** | `users.full_name` (`NOT NULL`) | Require full name at registration. |
| `users.owner_id` | **Replace** | `users.tenant_id` (`UUID NOT NULL FK -> tenants.id`) | Eliminate ambiguous `owner_id=NULL` self-FK pattern; all users belong explicitly to a `tenants` record. |
| `users.created_at` | **Modify** | `users.created_at` (`TIMESTAMPTZ`) | Timezone-aware UTC timestamp. |
| *(new)* | **Newly Introduce** | `tenants.*`, `users.email`, `users.phone`, `users.staff_title`, `users.is_active`, `users.updated_at`, `sessions.*` | Tenant isolation, active/inactive login enforcement, server-side sessions. |

### 3.2 V1 `workers` → V2 `staff_invitations` + `users`
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `workers.id` | **Deprecate / Split** | `staff_invitations.id` & `users.id` | Eliminates split identity (`workers.id` vs `users.id`) that caused orphan accounts on deletion and `worker_id=0` bugs. |
| `workers.owner_id` | **Rename / Modify** | `staff_invitations.tenant_id` / `users.tenant_id` | Explicit tenant FK. |
| `workers.name` | **Split** | `staff_invitations.invitee_name` → `users.full_name` | Pre-fills invitation, then owned by the `users` profile. |
| `workers.role` | **Rename** | `staff_invitations.staff_title` → `users.staff_title` | Separates operational title (`Driver`, `Picker`, etc.) from RBAC permission role (`OWNER` / `STAFF`). |
| `workers.status` | **Modify** | `users.is_active` (`BOOLEAN`) | Enforces deactivation at login & session validation, not only in assignment dropdowns. |
| `workers.phone` | **Move** | `staff_invitations.invitee_phone` → `users.phone` | Stored directly on staff user account. |
| `workers.worker_code` | **Replace** | `staff_invitations.token_hash` (with `expires_at` & `status`) | Replaces guessable/non-expiring `WK-XXXXXX` codes with hashed, single-use, expiring tokens. |
| `workers.user_id` | **Split** | `staff_invitations.accepted_by_user_id` | Removes fragile lazy name-matching migration (`get_worker_id_for_user`). |

### 3.3 V1 `customers` → V2 `customers` *(Phase 2)*
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `customers.id` | **Modify** | `customers.id` (`UUID` PK) | Non-enumerable PK. |
| `customers.owner_id` | **Rename / Modify** | `customers.tenant_id` (`UUID NOT NULL FK -> tenants.id`) | Multi-tenant foreign key. |
| `customers.business_name` | **Retain** | `customers.business_name` (`VARCHAR(160)` NOT NULL) | Core retailer identifier (`INDEX(tenant_id, business_name)`). |
| `customers.contact_person` | **Retain** | `customers.contact_person` (`VARCHAR(120)`) | Retailer contact name. |
| `customers.phone` | **Retain** | `customers.phone` (`VARCHAR(32)`) | Retailer phone. |
| `customers.address` | **Retain** | `customers.address` (`TEXT`) | Delivery address. |
| `customers.credit_limit` | **Modify** | `customers.credit_limit` (`NUMERIC(12,2)` DEFAULT `0.00`) | Fix float rounding drift; enforced via check/service rules. |
| `customers.current_balance` | **Modify** | `customers.current_balance` (`NUMERIC(12,2)` DEFAULT `0.00`) | Precision monetary field maintained transactionally alongside immutable `customer_ledger` entries (`SUM(debits) - SUM(credits)`). |
| `customers.created_at` | **Modify** | `customers.created_at` (`TIMESTAMPTZ`) + `updated_at` | UTC audit timestamps + `is_active` for safe archival instead of hard delete. |

### 3.4 V1 `inventory` → V2 `products` + `stock_movements` *(Phase 2)*
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `inventory.id` | **Rename / Modify** | `products.id` (`UUID` PK) | Clear separation between product master and stock movements. |
| `inventory.owner_id` | **Rename / Modify** | `products.tenant_id` (`UUID NOT NULL FK -> tenants.id`) | Tenant scoping. |
| `inventory.sku` | **Modify** | `products.sku` (`VARCHAR(64)` NOT NULL, `UNIQUE(tenant_id, sku)`) | Enforced consistently in PostgreSQL. |
| `inventory.name` | **Retain** | `products.name` (`VARCHAR(160)` NOT NULL) | Product display name. |
| `inventory.category` | **Retain** | `products.category` (`VARCHAR(80)`) | Category filtering. |
| `inventory.quantity` | **Split** | `products.stock_qty` (`INTEGER` CHECK `>= 0`) + `stock_movements` (`delta_qty`, `reason`, `reference_id`) | Preserve fast stock lookup while recording immutable stock movement history (`RESTOCK`, `ORDER_DEDUCT`, `CANCEL_RESTORE`, `ADJUSTMENT`). |
| `inventory.unit` | **Retain** | `products.unit` (`VARCHAR(24)` DEFAULT `'pcs'`) | Display unit. |
| `inventory.price` | **Modify** | `products.selling_price` (`NUMERIC(12,2)` NOT NULL) | Exact currency precision. |
| `inventory.cost` | **Modify** | `products.cost_price` (`NUMERIC(12,2)` NOT NULL) | Exact currency precision. |
| `inventory.min_stock_level` | **Retain** | `products.min_stock_level` (`INTEGER` DEFAULT `10`) | Low-stock threshold. |
| `inventory.created_at` | **Modify** | `products.created_at` (`TIMESTAMPTZ`) + `updated_at` + `is_active` | Soft archival instead of destructive `DELETE` breaking `order_items`. |

### 3.5 V1 `orders` & `order_items` → V2 `orders` & `order_items` *(Phase 2)*
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `orders.id` | **Modify** | `orders.id` (`UUID`) + `orders.order_number` (`SERIAL` / per-tenant seq) | Preserve human-readable `#ORD-...` numbers while preventing UUID/IDOR leaks. |
| `orders.owner_id` | **Rename / Modify** | `orders.tenant_id` (`UUID NOT NULL`) | Tenant isolation. |
| `orders.customer_id` | **Modify** | `orders.customer_id` (`UUID NOT NULL FK -> customers(id) ON DELETE RESTRICT`) | Eliminates nullable/orphan customers. |
| `orders.order_date` | **Modify** | `orders.ordered_at` (`TIMESTAMPTZ`) + `created_at`, `updated_at` | Timezone-aware timestamps. |
| `orders.status` | **Modify** | `orders.status` (`OrderStatus`: `'PENDING' | 'PROCESSING' | 'DELIVERED' | 'CANCELLED'`) | Strict enum supporting full lifecycle including cancellation + restock. |
| `orders.total_amount` | **Modify** | `orders.total_amount` (`NUMERIC(12,2)`) + `paid_amount` + `due_amount` | Tracks order-level paid and outstanding amounts accurately across partial installments. |
| `orders.payment_status` | **Modify** | `orders.payment_status` (`PaymentStatus`: `'UNPAID' | 'PARTIAL' | 'PAID'`) | Computed deterministically from `paid_amount` vs `total_amount`. |
| `order_items.id` | **Modify** | `order_items.id` (`UUID` PK) | Non-enumerable PK. |
| *(new)* | **Newly Introduce** | `order_items.tenant_id` (`UUID NOT NULL`) | Enables direct RLS/tenant filtering without extra joins. |
| `order_items.order_id` | **Modify** | `order_items.order_id` (`UUID NOT NULL FK -> orders(id) ON DELETE CASCADE`) | Non-null parent order FK. |
| `order_items.item_id` | **Rename / Modify** | `order_items.product_id` (`UUID NOT NULL FK -> products(id) ON DELETE RESTRICT`) | Prevents deleting products with order history. |
| `order_items.quantity` | **Retain** | `order_items.quantity` (`INTEGER NOT NULL CHECK > 0`) | Enforced positive quantity. |
| `order_items.price_at_order` | **Rename / Modify** | `order_items.unit_price` (`NUMERIC(12,2)`) + `line_total` (`NUMERIC(12,2)`) | Exact price snapshot and stored line total. |

### 3.6 V1 `deliveries` → V2 `deliveries` *(Phase 2)*
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `deliveries.id` | **Modify** | `deliveries.id` (`UUID` PK) | Non-enumerable PK. |
| *(new)* | **Newly Introduce** | `deliveries.tenant_id` (`UUID NOT NULL`) | Direct tenant scoping & RLS enforcement. |
| `deliveries.order_id` | **Modify** | `deliveries.order_id` (`UUID NOT NULL UNIQUE FK -> orders(id) ON DELETE CASCADE`) | Enforces 1 active delivery per order and prevents nulls. |
| `deliveries.worker_id` | **Rename / Modify** | `deliveries.assigned_staff_id` (`UUID Nullable FK -> users(id) ON DELETE SET NULL`) | References `users(id)` directly (no separate `workers` ID space, no `0` FK errors). |
| `deliveries.delivery_status` | **Modify** | `deliveries.status` (`DeliveryStatus`: `'SCHEDULED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED'`) | Enum constraint. |
| `deliveries.delivery_date` | **Split** | `deliveries.scheduled_at` (`TIMESTAMPTZ`) + `deliveries.completed_at` (`TIMESTAMPTZ`) | Distinguishes dispatch timestamp from actual completion/failure time. |
| `deliveries.notes` | **Split** | `deliveries.notes` + `deliveries.failure_reason` | Prevents payment notes and failure reasons from overwriting each other. |

### 3.7 V1 `payment_history` → V2 `payments` + `payment_allocations` + `customer_ledger` *(Phase 3)*
| V1 Column | Action | V2 Destination | Rationale |
|---|---|---|---|
| `payment_history.id` | **Replace** | `payments.id`, `customer_ledger.id` (`UUID` PK) | Separates cash receipts from ledger journal entries. |
| *(new)* | **Newly Introduce** | `payments.tenant_id`, `customer_ledger.tenant_id` (`UUID NOT NULL`) | Direct multi-tenant isolation. |
| *(new)* | **Newly Introduce** | `payments.customer_id` (`UUID NOT NULL`) | Supports both order-linked collections AND standalone credit repayments! |
| `payment_history.order_id` | **Split** | `payment_allocations` (`payment_id`, `order_id`, `allocated_amount`) | Supports upfront payments, partial installments, and multi-order lump-sum settlements without over-crediting. |
| `payment_history.delivery_id` | **Modify** | `payments.delivery_id` (`UUID Nullable FK -> deliveries(id) ON DELETE SET NULL`) | Optional link if collected during delivery. |
| `payment_history.worker_id` | **Rename / Modify** | `payments.collected_by_user_id` (`UUID NOT NULL FK -> users(id)`) | Always records the real authenticated user (`OWNER` or `STAFF`) who collected/logged the payment—eliminates `worker_id = 0` crash. |
| `payment_history.amount` | **Modify** | `payments.amount` (`NUMERIC(12,2) CHECK >= 0`) | Exact currency precision. |
| `payment_history.payment_mode` | **Modify** | `payments.payment_mode` (`PaymentMode`: `'CASH' | 'UPI' | 'CARD' | 'CHEQUE' | 'BANK_TRANSFER'`) | Enum constraint. |
| `payment_history.outcome` | **Split** | `deliveries.status` + `payments` (only created when `amount > 0`) | Failed deliveries no longer pollute `payments` with `amount = 0, mode = '—'` dummy rows. |
| `payment_history.collected_at` | **Modify** | `payments.collected_at` (`TIMESTAMPTZ NOT NULL`) | UTC timestamp. |
| `payment_history.notes` | **Retain** | `payments.notes` (`TEXT`) | Preserved intact without silent overwriting. |
| *(new)* | **Newly Introduce** | `customer_ledger` (`id`, `tenant_id`, `customer_id`, `entry_type` `'ORDER_DEBIT' \| 'PAYMENT_CREDIT' \| 'MANUAL_ADJUSTMENT'`, `amount`, `balance_after`, `order_id?`, `payment_id?`, `created_by_user_id`, `notes`, `created_at`) | **Append-only immutable credit ledger** eliminating silent balance overwrites. |

---

## 4. Financial Accounting Invariants for V2
1. **No Floating-Point Money:** Every monetary column uses PostgreSQL `NUMERIC(12, 2)`.
2. **Immutable Financial Journal:** `customer_ledger`, `payments`, `payment_allocations`, and `stock_movements` are append-only; corrections require compensating reversal entries rather than `UPDATE` / `DELETE`.
3. **Accurate Order-Level Payment Allocation:**
   - Creating an order with `total_amount = 1000` and `upfront_paid = 300` records:
     - `orders`: `total_amount = 1000`, `paid_amount = 300`, `due_amount = 700`, `payment_status = 'PARTIAL'`
     - `customer_ledger`: `+1000` (`ORDER_DEBIT`) and `-300` (`PAYMENT_CREDIT`) → net `+700` balance change
     - `payments` + `payment_allocations`: `300` allocated to that order.
   - Later delivery settlement of the remaining `700` reads `order.due_amount` (`700`), never blindly `order.total_amount` (`1000`), preventing double-deduction from `customers.current_balance`.
4. **Post-Delivery Repayments:** Customers can pay down open balances or `PARTIAL` orders even after `deliveries.status = 'DELIVERED'`.

---

## 5. V1-to-V2 Data Migration Strategy (Deferred to Phase 4 / Post-Cutover)
1. **No Phase 1 Production Migration:** Phase 1 operates exclusively on clean PostgreSQL databases (`dev` and `test`). Legacy `wholesale.db` and V1 Supabase remain untouched.
2. **Future ETL Mapping Path:**
   - Create one `tenants` row per V1 `owner` user (`role = 'owner'`).
   - Map V1 `users` and `workers` into V2 `users`, forcing password re-hash (`bcrypt`/`sha256` legacy check on first V2 login → transparent upgrade to Argon2id, or forced password reset).
   - Migrate `customers`, `products` (from `inventory`), `orders`, `order_items`, `deliveries`, and replay `orders` + `payment_history` into `payments`, `payment_allocations`, and `customer_ledger` with reconciliation checks against V1 `customers.current_balance`.
