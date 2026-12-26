# Legacy Business Logic & Functional Audit (OkCredit V1)

> **Purpose:** Document every existing business workflow, SQL transaction, authorization rule, calculation, and defect discovered in the OkCredit V1 codebase (`app.py`, `database.py`, `db.py`, `styles.py`, `views/*.py`) so V2 preserves valid domain behavior while fixing structural flaws.

---

## 1. Database Initialization & Dual-Backend Mechanics
- **Startup Hook (`app.py:39` -> `db.init_db()`):** Runs on every single Streamlit rerun.
  - When `is_postgres()` is false (no `[supabase].db_url` and no `SUPABASE_DB_URL`), `init_db()` runs `create_tables()`, `_run_migrations()` (adds missing `owner_id` and `worker_code` columns, assigns orphaned `NULL` `owner_id` rows to the first `owner` account), and `seed_sample_data()`.
  - When `is_postgres()` is true, DDL/migrations are skipped and only `seed_sample_data()` executes (`SELECT COUNT(*) FROM users`; inserts default admin owner only if count is `0`).
- **Connection Layer (`database.py`):**
  - `_get_supabase_url()` reads `st.secrets["supabase"]["db_url"]` first, then `os.environ["SUPABASE_DB_URL"]`.
  - Uncommitted local code catches `_PGConn` connection errors and silently falls back to local `wholesale.db`, causing split-brain behavior if Supabase is unreachable.
  - `_adapt_sql()` converts SQLite syntax (`?`, `INTEGER PRIMARY KEY AUTOINCREMENT`, `INSERT OR IGNORE`, `DATE(col)`, `PRAGMA`) into PostgreSQL syntax and appends `RETURNING id` on inserts.
  - **Defect:** `database.py:405` prints `"Supabase URL:", url` (exposing database credentials to server logs), and `_PGCursor.fetchall()`/`.fetchone()` catch and swallow all exceptions (`[]`/`None`).

---

## 2. Authentication, Registration & Multi-Tenant Scoping

### 2.1 Owner Registration (`app.py:116, 208-288`, `db.py:286-329`)
- **Inputs:** `Full Name *`, `Username *` (min 3 chars), `Password *` (min 6 chars), `Confirm Password *`, `Role = Owner`, `Access Code *`.
- **Gate:** `Access Code` must equal the hardcoded literal `OWNER_SECRET` in `app.py:116`.
- **Database Operation:** `register_user()` checks `SELECT id FROM users WHERE username=?`, hashes the password via SHA-256 (`hashlib.sha256`), inserts into `users` with `role='owner'`, `owner_id=None`.
- **Session Setup:** `st.session_state["owner_id"] = user["id"]` (every owner gets an isolated workspace keyed by their own `users.id`).

### 2.2 Worker Invitation & Registration (`views/workers.py`, `db.py:1143-1235`, `app.py:234-286`)
- **Step 1 (Owner adds worker):** Owner submits `Full Name *`, `Phone Number`, `Role *` (`Driver`, `Picker`, `Manager`, `Supervisor`, `Accountant`, `Other`).
  - `add_worker()` calls `generate_worker_code()` to generate a globally unique `WK-XXXXXX` code (6 uppercase alphanumeric characters checked against `workers.worker_code`) and inserts into `workers` with `owner_id`, `status='Active'`, `user_id=NULL`.
- **Step 2 (Worker registers):** Worker selects `Worker` role and enters the `WK-XXXXXX` code.
  - `get_worker_by_code()` looks up `workers` by uppercased code (`SELECT * FROM workers WHERE worker_code=?`).
  - Rejects if not found or if `worker_record["user_id"]` is already non-null.
  - Calls `register_user(..., role='worker', owner_id=worker_record["owner_id"])` and `link_user_to_worker(user["id"], worker_record["id"])` (sets `workers.user_id = user.id`).
  - Note: Registration and linking are **two separate SQL transactions** (not atomic).
- **V2 Rule to Preserve:** Staff accounts belong strictly to the inviting business tenant, and an invitation code is single-use and ties the user account to that tenant.

### 2.3 Login & Session Resolution (`app.py:52-106`, `db.py:257-280, 835-869`)
- `authenticate_user(username, password)` hashes password with SHA-256 (`bcrypt` is imported/pinned in `requirements.txt` but unused) and compares with `users.password`.
  - **Defect:** Prints username, input hash (mislabeled `"MD5:"`), and stored hash to stdout (`db.py:261-273`).
- `login()` sets session keys (`authenticated`, `user_id`, `username`, `full_name`, `role`, `owner_id`).
  - For owners: `owner_id = user["id"]`.
  - For workers: `owner_id = user["owner_id"]`, falling back to `get_worker_id_for_user(user["id"])` and querying `workers.owner_id`, or `user["id"]` as a final unsafe fallback.
  - **Defect:** `get_worker_id_for_user()` lazily matches `workers.name = users.full_name` (and omits `owner_id` if `users.owner_id` is NULL) and executes `UPDATE workers SET user_id=?` inside a read helper.
- **Authorization Gaps:**
  - `Inactive` workers or deleted worker profiles (`delete_worker` keeps `users` row) are **not blocked** from logging in.
  - `route_page()` trusts `st.session_state["sidebar_nav"]`; several views (`dashboard`, `analytics`, `deliveries`, `my_deliveries`) lack internal role checks.

---

## 3. Customer & Credit Management (`views/customers.py`, `db.py:413-482`)
- **Operations:**
  - Search (`get_all_customers`): `LIKE %search%` on `business_name`, `contact_person`, `phone`, ordered by `business_name`, scoped by `owner_id`.
  - Create (`add_customer`) / Update (`update_customer`): Owner can directly set/overwrite `credit_limit` and `current_balance` (`>= 0`).
  - Delete (`delete_customer`): Executes `DELETE FROM customers WHERE id=? AND owner_id=?` (fails on PG if referenced by `orders`; orphans `orders` on SQLite).
- **Credit Calculations:**
  - `usage_pct = (current_balance / credit_limit * 100)` if `credit_limit > 0` else `0`.
  - Visual threshold indicators: Red (`>= 90%`), Yellow (`>= 60%`), Green (`< 60%`).
  - Available credit in Orders: `max(0.0, credit_limit - current_balance)`.
- **Gaps:** `credit_limit` is purely informational—nothing stops creating orders that exceed `credit_limit`. Direct balance edits have no audit trail or ledger transactions.

---

## 4. Inventory Management (`views/inventory.py`, `db.py:487-584`)
- **Operations:**
  - Search & Category filter (`get_all_inventory`, `get_inventory_categories`): `LIKE %search%` on `name`, `sku`, `category`, exact match on `category` unless `'All'`.
  - Computed SQL field: `CASE WHEN quantity < min_stock_level THEN 1 ELSE 0 END AS low_stock`.
  - Create/Update (`add_inventory_item`, `update_inventory_item`): UI enforces non-empty `sku`/`name` and `price > 0`, `cost > 0`. Catches unique constraint errors for duplicate SKU.
  - Delete (`delete_inventory_item`): Unprotected hard delete.
- **Calculations:**
  - Item margin: `((price - cost) / cost * 100)` if `cost > 0` else `0`.
  - Total stock value (`Inventory` page & `Dashboard` & `Analytics`): `SUM(quantity * price)` (computed at **selling price**, not cost).
- **V2 Rule to Preserve:** SKU uniqueness must be enforced per-tenant (`UNIQUE(tenant_id, sku)`), `min_stock_level` alerts when `quantity < min_stock_level`, and stock deductions must prevent negative inventory.

---

## 5. Order Creation, Order Items & Stock Deduction (`views/orders.py`, `db.py:589-736`)
- **Workflow (`_render_order_creation` + `create_full_order`):**
  1. Select customer (`get_customers_for_dropdown`).
  2. Add in-stock items (`get_inventory_in_stock`, `quantity > 0`) to session `order_cart`, checking live stock via `get_current_stock()`. Note: price is cached in session cart when added.
  3. Enter `amount_received` (`0.0` to `total`).
  4. `create_full_order(owner_id, customer_id, cart, amount_received)` executes an atomic DB transaction:
     - Computes `total_amount = sum(item["quantity"] * item["price"] for item in cart)`.
     - Clamps `amount_received = min(amount_received, total_amount)` and `outstanding = total_amount - amount_received`.
     - Derives `payment_status`: `'Paid'` (`amount_received >= total_amount`), `'Partial'` (`> 0`), or `'Unpaid'` (`0`).
     - Re-checks `inventory.quantity >= item["quantity"]` scoped by `owner_id`.
     - Inserts `orders` with `status = 'Processing'` (note: initial default in DDL is `'Pending'`, yet `create_full_order` immediately sets `'Processing'`).
     - Inserts `order_items` with `price_at_order = item["price"]` (preserving historical price).
     - Deducts stock: `UPDATE inventory SET quantity = quantity - ? WHERE id=? AND owner_id=?`.
     - Increases customer credit balance: `UPDATE customers SET current_balance = current_balance + ? WHERE id=? AND owner_id=?`.
     - Auto-creates one `deliveries` row: `INSERT INTO deliveries (order_id, delivery_status) VALUES (?, 'Scheduled')`.
- **Critical Financial Gap:** Upfront `amount_received > 0` updates `orders.payment_status` and reduces the increase to `customers.current_balance`, **but NEVER inserts a `payment_history` record**, causing underreported collections in `get_today_collections()` and `views/analytics.py` (`Collection Rate`).
- **Missing Workflows:** No order editing, cancellation (`Cancelled` badge exists in CSS/view maps only), or stock restoration on failure/cancellation.

---

## 6. Delivery Assignment & Settlement (`views/deliveries.py`, `views/my_deliveries.py`, `db.py:741-1020`)

### 6.1 Owner Delivery Management (`views/deliveries.py`)
- **Tabs:** `All`, `Pending` (`Scheduled`), `Out for Delivery`, `Delivered`, `Failed`.
- **Dispatch (`assign_delivery_to_worker`):** Sets `deliveries.worker_id`, `delivery_status = 'Out for Delivery'`, `delivery_date = CURRENT_TIMESTAMP`, and `orders.status = 'Processing'`.
- **Re-schedule Failed (`update_delivery_status_only(..., "Scheduled")`):** Resets `delivery_status='Scheduled'`, `worker_id=NULL` (leaves `orders.status` unchanged).
- **Direct Owner Settlement:** Calls `_render_payment_form` passing `worker_id = d.get("worker_id") or 0` → **breaks PostgreSQL FK** (`payment_history.worker_id -> workers.id`) whenever delivery has no assigned worker (`worker_id = 0`).

### 6.2 Worker Queue (`views/my_deliveries.py`)
- Resolves `worker_id` via `get_worker_id_for_user(user_id)`.
- Shows active runs (`delivery_status NOT IN ('Delivered', 'Failed')`) and last 20 completed runs (`delivery_status IN ('Delivered', 'Failed')`).
- Provides `tel:{phone}` link and `https://www.google.com/maps/search/?api=1&query=...` link.

### 6.3 Delivery Settlement & Payment Collection (`record_delivery_outcome`)
Executes atomically for outcomes `'full'`, `'partial'`, `'none'`, `'failed'`:
- **`failed`:** Sets `deliveries.delivery_status = 'Failed'`, `delivery_date = CURRENT_TIMESTAMP`, `notes = fail_reason`, inserts `payment_history` (`amount=0`, `payment_mode='—'`, `outcome='failed'`). Does NOT alter `orders.status` or `customers.current_balance`.
- **`full`:** Sets `collected = total`, `new_bal = max(0.0, current_bal - total)`, `new_pay_st = 'Paid'`, `orders.status = 'Delivered'`, `deliveries.delivery_status = 'Delivered'`, inserts `payment_history`.
- **`partial`:** Sets `collected = amount_collected`, `new_bal = max(0.0, current_bal - collected)`, `new_pay_st = 'Paid' if collected >= total else 'Partial'`, `orders.status = 'Delivered'`, `deliveries.delivery_status = 'Delivered'`, inserts `payment_history`.
- **`none`:** Keeps `current_bal` and `old_pay_st`, sets `orders.status = 'Delivered'`, `deliveries.delivery_status = 'Delivered'`, inserts `payment_history` with `amount = 0`.
- **Critical Accounting Bugs in `record_delivery_outcome`:**
  1. **No `owner_id` check:** Accepts raw IDs (`delivery_id`, `order_id`, `customer_id`) without verifying tenant ownership.
  2. **Over-crediting on `full` after upfront `Partial`:** Deducts the full `order.total_amount` from `customer.current_balance`, ignoring any upfront payment already subtracted during `create_full_order`!
  3. **No post-delivery balance collection:** Once `partial` or `none` completes a delivery (`delivery_status = 'Delivered'`), payment controls disappear in both Owner and Worker UIs, leaving no mechanism to record subsequent installment payments.
  4. **Silent note loss:** `views/deliveries.py:283` and `views/my_deliveries.py:267` never pass `notes` for `partial`, and `record_delivery_outcome` (`db.py:973-976`) overwrites `notes` with formatted amount strings for all non-`failed` outcomes.

---

## 7. Dashboard & Analytics Queries (`views/dashboard.py`, `views/analytics.py`, `db.py:335-407, 1026-1138`)

### 7.1 Dashboard (`get_dashboard_stats`, `get_today_collections`, `get_outstanding_balances`)
- `total_customers`: `COUNT(*)` on `customers`
- `total_items`: `COUNT(*)` on `inventory`
- `total_orders`: `COUNT(*)` on `orders`
- `pending_orders`: `COUNT(*)` where `orders.status = 'Pending'` (note: `create_full_order` sets `'Processing'`, so this remains 0 for UI-created orders)
- `total_revenue`: `SUM(orders.total_amount)` where `payment_status = 'Paid'` (ignores `Partial` paid amounts)
- `stock_value`: `SUM(quantity * price)` on `inventory`
- `low_stock_count`: `COUNT(*)` where `quantity < min_stock_level`
- `pending_deliveries`: `COUNT(*)` where `delivery_status IN ('Scheduled', 'Out for Delivery')`
- `total_workers`: `COUNT(*)` on `workers` where `status = 'Active'`
- `unpaid_balance`: `SUM(customers.current_balance)`
- `today` summary (`DATE(col) = today`):
  - `total`: `SUM(payment_history.amount)` for today
  - `workers`: `GROUP BY ph.worker_id, w.name`
  - `delivered` / `failed`: count of `deliveries` with `DATE(delivery_date) = today`

### 7.2 Business Analytics (`views/analytics.py`)
- Cached via `@st.cache_data(ttl=300)` keyed by `owner_id`; loads full `orders`, `order_items`, `inventory`, `customers`, `payment_history`, `deliveries` into Pandas DataFrames.
- Computes Today/Weekly/Monthly sales (filtering `orders.order_date`), `Average Order Value`, `Pending Payments`, `Inventory Value`, `Active Customers`, and `Collection Rate = total_paid / (total_paid + pending_payments) * 100`.
- Renders 6 Plotly Express charts (Revenue Area, Top 5 Customers Bar, Fast Moving Products Bar, Low Stock Bar, Payment Status Donut, Delivery Status Donut) and 6 rule-based "AI Business Insights".

---

## 8. Business Rules to Preserve vs. Fix in OkCredit V2

| Rule / Behavior | Keep in V2? | V2 Evolution |
|---|---|---|
| Strict multi-tenant data isolation per business | **Preserve & Strengthen** | Introduce explicit `tenants` table (`tenant_id` on all tenant-owned tables, derived strictly from authenticated server session + optional PostgreSQL RLS). |
| Owner + Staff (Worker) role separation | **Preserve & Strengthen** | Enforce `OWNER` vs `STAFF` at API middleware level (`auth` + `role` + `tenant`), not just UI sidebar visibility. |
| Invite-code onboarding for staff | **Preserve & Harden** | Replace short static `WK-XXXXXX` codes with cryptographically random, hashed, single-use, time-limited `staff_invitations` tokens. |
| Stock check + atomic deduction + historical price capture (`price_at_order`) | **Preserve (Phase 2)** | Keep transactional order creation + historical price snapshot; add `stock_movements` audit log and order cancellation restoration. |
| Per-tenant SKU uniqueness & low-stock threshold (`quantity < min_stock_level`) | **Preserve (Phase 2)** | Enforce `UNIQUE(tenant_id, sku)` cleanly in PostgreSQL from day one. |
| 4 delivery settlement outcomes + payment mode tracking | **Preserve & Fix (Phase 2/3)** | Preserve modes & outcomes, fix `worker_id=0` FK error (`NULL` allowed), track `paid_amount` per order, and make `customer_ledger` immutable. |
| Upfront + post-delivery credit accounting | **Fix (Phase 3)** | Record upfront order payments in `payments`/`customer_ledger`, allocate repayments accurately across orders, use `NUMERIC(12,2)`. |
