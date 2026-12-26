# Legacy Database Audit (OkCredit V1)

> **Scope & Method:** Read-only inspection of `supabase_schema.sql`, `db.py` (`create_tables()` / `_run_migrations()`), `database.py`, `app.py`, `views/*.py`, and read-only SQLite `sqlite_master` / `PRAGMA` metadata queries against `wholesale.db` (SQLite `3.45.3`). No records or schemas were modified, and no connection was opened to the remote Supabase database.

---

## 1. Existing Database Tables

### 1.1 Application Tables (8 tables)
1. `users` — Authentication accounts for owners (`owner_id IS NULL`) and workers (`owner_id -> users.id`).
2. `customers` — Wholesale retailer accounts, contact info, credit limits, and mutable outstanding balances.
3. `inventory` — Product catalog, current stock count, unit, buy cost, selling price, and low-stock threshold.
4. `orders` — Order header records linking an owner and customer, storing total amount, fulfillment status, and payment status.
5. `order_items` — Line items belonging to an order, capturing quantity and unit price snapshot at order time.
6. `workers` — Staff directory created by owners, storing invite codes (`WK-XXXXXX`) and optional link to `users.id`.
7. `deliveries` — Delivery execution records (1:1 per created order in current workflow), tracking assigned worker, delivery status, date, and notes.
8. `payment_history` — Payment/failure events recorded during delivery settlement (excludes upfront payments made at order creation).

### 1.2 Additional Database Objects Discovered in `wholesale.db`
| Object | Type | Purpose | Observed State |
|---|---|---|---|
| `sqlite_sequence` | SQLite internal table | Auto-created by SQLite because PKs use `AUTOINCREMENT`; tracks highest assigned sequence IDs. | `users`: `seq = 3`, `workers`: `seq = 1` |
| `sqlite_autoindex_users_1` | SQLite auto-index | Implicit unique index backing `users.username UNIQUE`. | Present on `users(username)` |

### 1.3 Local SQLite (`wholesale.db`) Snapshot (Read-Only)
- `users`: **3 rows** (2 `owner` rows with `owner_id IS NULL`, 1 `worker` row with `owner_id` set)
- `workers`: **1 row** (`owner_id = 2`, `role = 'Driver'`, `status = 'Active'`, linked `user_id IS NOT NULL`, `worker_code IS NOT NULL`)
- `customers`: **0 rows**
- `inventory`: **0 rows**
- `orders`: **0 rows**
- `order_items`: **0 rows**
- `deliveries`: **0 rows**
- `payment_history`: **0 rows**

---

## 2. Complete Column-Level Inventory (PostgreSQL vs. SQLite)

> **Note on SQLite `PRAGMA table_info` nullability:** In SQLite, `INTEGER PRIMARY KEY AUTOINCREMENT` reports `notnull = 0` (`pk = 1`), though SQLite treats it as a non-null 64-bit rowid integer PK.

### 2.1 `users`
- **Relationships:** Self-referencing hierarchy (`users.owner_id -> users.id` on PG); referenced as tenant owner by `customers.owner_id`, `inventory.owner_id`, `orders.owner_id`, `workers.owner_id`; referenced by `workers.user_id`.
- **Indexes:**
  - PostgreSQL: `users_pkey` (`id`), `users_username_key` (`username`), `idx_users_owner` (`owner_id`).
  - SQLite: `sqlite_autoindex_users_1` (`username`, unique).

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes (`AUTOINCREMENT` in SQLite) | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `username` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | `UNIQUE` (both) |
| `password` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | No |
| `role` | `TEXT` / `TEXT` | No | None | `NOT NULL` | `'worker'` | No |
| `full_name` | `TEXT` / `TEXT` | No | None | Nullable | None | No |
| `owner_id` | `INTEGER` / `INTEGER` | No | PG: `users(id) ON DELETE SET NULL` / SQLite: **None** | Nullable | None | No |
| `created_at` | `TIMESTAMP` / `TIMESTAMP` | No | None | Nullable | `CURRENT_TIMESTAMP` | No |

### 2.2 `customers`
- **Relationships:** Belongs to `users` via `owner_id`; referenced by `orders.customer_id`.
- **Indexes:**
  - PostgreSQL: `customers_pkey` (`id`), `idx_customers_owner` (`owner_id`).
  - SQLite: **None** (`idx_customers_owner` absent).

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `owner_id` | `INTEGER` / `INTEGER` | No | PG: `users(id) ON DELETE CASCADE` / SQLite: **None** | `NOT NULL` | None | No |
| `business_name` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | No |
| `contact_person` | `TEXT` / `TEXT` | No | None | Nullable | None | No |
| `phone` | `TEXT` / `TEXT` | No | None | Nullable | None | No |
| `address` | `TEXT` / `TEXT` | No | None | Nullable | None | No |
| `credit_limit` | `REAL` / `REAL` | No | None | Nullable | `0.0` | No |
| `current_balance` | `REAL` / `REAL` | No | None | Nullable | `0.0` | No |
| `created_at` | `TIMESTAMP` / `TIMESTAMP` | No | None | Nullable | `CURRENT_TIMESTAMP` | No |

### 2.3 `inventory`
- **Relationships:** Belongs to `users` via `owner_id`; referenced by `order_items.item_id`.
- **Indexes:**
  - PostgreSQL: `inventory_pkey` (`id`), unique constraint index on `(owner_id, sku)`, `idx_inventory_owner` (`owner_id`).
  - SQLite: **None** (missing both `UNIQUE(owner_id, sku)` and `idx_inventory_owner`).

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `owner_id` | `INTEGER` / `INTEGER` | No | PG: `users(id) ON DELETE CASCADE` / SQLite: **None** | `NOT NULL` | None | Part of PG `UNIQUE(owner_id, sku)` |
| `sku` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | PG: `UNIQUE(owner_id, sku)` / SQLite: **None** |
| `name` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | No |
| `category` | `TEXT` / `TEXT` | No | None | Nullable | None | No |
| `quantity` | `INTEGER` / `INTEGER` | No | None | Nullable | `0` | No |
| `unit` | `TEXT` / `TEXT` | No | None | Nullable | `'pcs'` | No |
| `price` | `REAL` / `REAL` | No | None | `NOT NULL` | None | No |
| `cost` | `REAL` / `REAL` | No | None | `NOT NULL` | None | No |
| `min_stock_level` | `INTEGER` / `INTEGER` | No | None | Nullable | `10` | No |
| `created_at` | `TIMESTAMP` / `TIMESTAMP` | No | None | Nullable | `CURRENT_TIMESTAMP` | No |

### 2.4 `orders`
- **Relationships:** Belongs to `users` via `owner_id` and `customers` via `customer_id`; parent of `order_items`, `deliveries`, and `payment_history`.
- **Indexes:**
  - PostgreSQL: `orders_pkey` (`id`), `idx_orders_owner` (`owner_id`), `idx_orders_customer` (`customer_id`).
  - SQLite: **None**.

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `owner_id` | `INTEGER` / `INTEGER` | No | PG: `users(id) ON DELETE CASCADE` / SQLite: **None** | `NOT NULL` | None | No |
| `customer_id` | `INTEGER` / `INTEGER` | No | PG: `customers(id)` (no `ON DELETE`) / SQLite: **None** | Nullable | None | No |
| `order_date` | `TIMESTAMP` / `TIMESTAMP` | No | None | Nullable | `CURRENT_TIMESTAMP` | No |
| `status` | `TEXT` / `TEXT` | No | None | Nullable | `'Pending'` | No |
| `total_amount` | `REAL` / `REAL` | No | None | Nullable | `0.0` | No |
| `payment_status` | `TEXT` / `TEXT` | No | None | Nullable | `'Unpaid'` | No |

### 2.5 `order_items`
- **Relationships:** Child of `orders` (`order_id`) and references `inventory` (`item_id`). No direct `owner_id` column.
- **Indexes:**
  - PostgreSQL: `order_items_pkey` (`id`), `idx_order_items_order` (`order_id`).
  - SQLite: **None**.

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `order_id` | `INTEGER` / `INTEGER` | No | PG: `orders(id) ON DELETE CASCADE` / SQLite: **None** | Nullable | None | No |
| `item_id` | `INTEGER` / `INTEGER` | No | PG: `inventory(id)` (no `ON DELETE`) / SQLite: **None** | Nullable | None | No |
| `quantity` | `INTEGER` / `INTEGER` | No | None | `NOT NULL` | None | No |
| `price_at_order` | `REAL` / `REAL` | No | None | `NOT NULL` | None | No |

### 2.6 `workers`
- **Relationships:** Belongs to `users` via `owner_id`, optionally linked to `users` via `user_id`; referenced by `deliveries.worker_id` and `payment_history.worker_id`.
- **Indexes:**
  - PostgreSQL: `workers_pkey` (`id`), unique constraint index on `worker_code`, `idx_workers_owner` (`owner_id`), `idx_workers_user` (`user_id`).
  - SQLite: **None**.

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `owner_id` | `INTEGER` / `INTEGER` | No | PG: `users(id) ON DELETE CASCADE` / SQLite: **None** | `NOT NULL` | None | No |
| `name` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | No |
| `role` | `TEXT` / `TEXT` | No | None | `NOT NULL` | None | No |
| `status` | `TEXT` / `TEXT` | No | None | Nullable | `'Active'` | No |
| `phone` | `TEXT` / `TEXT` | No | None | Nullable | None | No |
| `worker_code` | `TEXT` / `TEXT` | No | None | Nullable | None | PG: `UNIQUE` / SQLite: **None** |
| `user_id` | `INTEGER` / `INTEGER` | No | PG: `users(id) ON DELETE SET NULL` / SQLite: **None** | Nullable | None | No |

### 2.7 `deliveries`
- **Relationships:** References `orders` (`order_id`) and `workers` (`worker_id`); referenced by `payment_history.delivery_id`. No direct `owner_id`.
- **Indexes:**
  - PostgreSQL: `deliveries_pkey` (`id`), `idx_deliveries_order` (`order_id`), `idx_deliveries_worker` (`worker_id`).
  - SQLite: **None**.

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `order_id` | `INTEGER` / `INTEGER` | No | PG: `orders(id) ON DELETE CASCADE` / SQLite: **None** | Nullable | None | No |
| `worker_id` | `INTEGER` / `INTEGER` | No | PG: `workers(id) ON DELETE SET NULL` / SQLite: **None** | Nullable | None | No |
| `delivery_status` | `TEXT` / `TEXT` | No | None | Nullable | `'Scheduled'` | No |
| `delivery_date` | `TIMESTAMP` / `TIMESTAMP` | No | None | Nullable | None | No |
| `notes` | `TEXT` / `TEXT` | No | None | Nullable | None | No |

### 2.8 `payment_history`
- **Relationships:** References `orders` (`order_id`), `deliveries` (`delivery_id`), and `workers` (`worker_id`). No direct `owner_id`.
- **Indexes:**
  - PostgreSQL: `payment_history_pkey` (`id`), `idx_payment_order` (`order_id`), `idx_payment_worker` (`worker_id`), `idx_payment_collected` (`collected_at`).
  - SQLite: **None**.

| Column | Type (PG / SQLite) | PK | FK (PG / SQLite) | Nullable | Default | Unique |
|---|---|---|---|---|---|---|
| `id` | `SERIAL` / `INTEGER` | Yes | None | `NOT NULL` (PK) | Sequence / Auto | PK |
| `order_id` | `INTEGER` / `INTEGER` | No | PG: `orders(id) ON DELETE CASCADE` / SQLite: **None** | Nullable | None | No |
| `delivery_id` | `INTEGER` / `INTEGER` | No | PG: `deliveries(id) ON DELETE SET NULL` / SQLite: **None** | Nullable | None | No |
| `worker_id` | `INTEGER` / `INTEGER` | No | PG: `workers(id) ON DELETE SET NULL` / SQLite: **None** | Nullable | None | No |
| `amount` | `REAL` / `REAL` | No | None | `NOT NULL` | `0.0` | No |
| `payment_mode` | `TEXT` / `TEXT` | No | None | Nullable | `'Cash'` | No |
| `outcome` | `TEXT` / `TEXT` | No | None | Nullable | `'full'` | No |
| `collected_at` | `TIMESTAMP` / `TIMESTAMP` | No | None | Nullable | `CURRENT_TIMESTAMP` | No |
| `notes` | `TEXT` / `TEXT` | No | None | Nullable | None | No |

---

## 3. Summary of Schema Differences (SQLite vs. PostgreSQL) & Structural Anomalies

1. **Missing Foreign Keys in SQLite:** Although `_SQLiteConn` sets `PRAGMA foreign_keys = ON` (`database.py:351`), `create_tables()` in `db.py` declares zero `REFERENCES` clauses. Consequently, `ON DELETE CASCADE` / `SET NULL` and FK rejections execute on Supabase PostgreSQL only, never on SQLite.
2. **Missing Unique Constraints in SQLite:**
   - `inventory` lacks `UNIQUE (owner_id, sku)` in SQLite, allowing duplicate SKUs locally despite `add_inventory_item()` / `update_inventory_item()` catching unique violations.
   - `workers.worker_code` lacks `UNIQUE` in SQLite (enforced only via application-level loop `generate_worker_code()`).
3. **Missing Indexes in SQLite:** All 13 `CREATE INDEX` statements exist only in `supabase_schema.sql`.
4. **PostgreSQL `REAL` Precision vs. Monetary Accounting:** All currency columns use `REAL` (IEEE-754 32-bit float in PostgreSQL, 64-bit float in SQLite) instead of `NUMERIC`/`DECIMAL`.
5. **Nullable Foreign Keys on Child Tables:** `orders.customer_id`, `order_items.order_id`, `order_items.item_id`, `deliveries.order_id`, and `payment_history.order_id` are nullable in DDL despite semantically requiring parent entities.
6. **Hard-Delete Traps:** `orders.customer_id` and `order_items.item_id` omit `ON DELETE` clauses in PG (`RESTRICT`), causing unhandled crashes when deleting customers/items referenced by orders, while SQLite leaves orphaned IDs hidden by `INNER JOIN`.
7. **Unenforced 1:1 Worker-User Link:** `workers.user_id` is not `UNIQUE` and `deliveries.order_id` is not `UNIQUE`, allowing potential duplicate worker bindings or duplicate delivery rows per order.
8. **Lack of `updated_at` and Soft-Delete Columns:** No table tracks modification timestamps or soft-deletion flags.

---

## 4. Column-to-Application Mapping

### 4.1 `users`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | Stored in `st.session_state["user_id"]` | `authenticate_user`, `register_user`, `login`, `seed_sample_data` | Owner tenant `owner_id` resolution | Yes |
| `username` | Sign In & Register forms (`app.py`) | `authenticate_user`, `register_user` | Auth lookup | Yes |
| `password` | Sign In & Register forms (`app.py`) | `authenticate_user`, `register_user`, `seed_sample_data` (`hash_password`) | SHA-256 verification | Yes |
| `role` | Sidebar profile pill (`app.py`), Register selectbox (`Owner`/`Worker`) | `authenticate_user`, `register_user`, `login`, `_run_migrations` | Controls `ALL_PAGES` nav filtering | Yes |
| `full_name` | Sidebar profile card (`app.py`), `My Deliveries` header, Register form | `authenticate_user`, `register_user`, `get_worker_id_for_user` | Fallback name-matching for worker linking | Yes |
| `owner_id` | Resolved silently at login (`app.py`) | `register_user`, `login`, `get_worker_id_for_user`, `_run_migrations` | Tenant scoping for workers | Yes (for workers) |
| `created_at` | Not displayed in UI | Inserted via DB default | None | Metadata only |

### 4.2 `customers`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | Internal key for edit/delete buttons, order dropdown, delivery settlement | `get_all_customers`, `get_customer_by_id`, `update_customer`, `delete_customer`, `get_customers_for_dropdown`, `create_full_order`, `record_delivery_outcome`, `get_outstanding_balances`, `views/analytics.py` | Join key for orders & analytics | Yes |
| `owner_id` | Session-scoped (not shown) | All customer CRUD, `get_dashboard_stats`, `get_outstanding_balances`, `views/analytics.py` | Tenant isolation filter | Yes |
| `business_name` | `Customers`, `Orders`, `Deliveries`, `My Deliveries`, `Dashboard`, `Analytics` | `get_all_customers`, `add_customer`, `update_customer`, `get_all_orders`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `get_outstanding_balances`, `views/analytics.py` | Grouped in Top Customers chart & Highest Dues insight | Yes |
| `contact_person` | `Customers` card/form, `Orders` retailer banner, `My Deliveries` card | `get_all_customers`, `add_customer`, `update_customer`, `get_customers_for_dropdown`, `get_deliveries_for_worker` | None | Optional |
| `phone` | `Customers` card/form, `Orders` dropdown, `Deliveries`, `My Deliveries` (`tel:`), `Dashboard` balances | `get_all_customers`, `add_customer`, `update_customer`, `get_customers_for_dropdown`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_outstanding_balances` | Search filter (`LIKE`) | Optional |
| `address` | `Customers` card/form, `Orders` banner, `Deliveries`, `My Deliveries` (Maps URL) | `get_all_customers`, `add_customer`, `update_customer`, `get_customers_for_dropdown`, `get_all_deliveries_detailed`, `get_deliveries_for_worker` | None | Optional |
| `credit_limit` | `Customers` card/form, `Orders` retailer banner | `get_all_customers`, `add_customer`, `update_customer`, `get_customers_for_dropdown`, `views/analytics.py` (fetched, unused) | `usage_pct = balance / credit_limit * 100`; `avail_credit = max(0, limit - balance)` | Business rule (display only, not enforced) |
| `current_balance` | `Customers` card/form, `Orders` banner, `Dashboard` KPI & balances, `Analytics` Pending Payments | `get_all_customers`, `add_customer`, `update_customer`, `create_full_order` (`+= outstanding`), `record_delivery_outcome` (`-= collected`), `get_dashboard_stats` (`SUM`), `get_outstanding_balances`, `views/analytics.py` | `SUM(current_balance)`, `collection_rate`, credit usage % | Yes |
| `created_at` | Returned by `get_all_customers`, not rendered in UI | Inserted via DB default | None | Metadata only |

### 4.3 `inventory`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | Internal key for edit/delete, order item selection | `get_all_inventory`, `get_item_by_id`, `update_inventory_item`, `delete_inventory_item`, `get_inventory_in_stock`, `get_current_stock`, `create_full_order`, `get_order_items_detail`, `views/analytics.py` | Join key for `order_items` | Yes |
| `owner_id` | Session-scoped (not shown) | All inventory CRUD, order stock check/deduction, dashboard & analytics queries | Tenant isolation & PG SKU uniqueness | Yes |
| `sku` | `Inventory` card/form, `Dashboard` low-stock table, `Orders` cart & receipt | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `get_inventory_in_stock`, `get_order_items_detail` | Search filter (`LIKE`) | Yes |
| `name` | `Inventory`, `Dashboard` low-stock, `Orders` dropdown/cart/receipt/history, `Analytics` | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `get_inventory_in_stock`, `get_order_items_detail`, `views/analytics.py` | Search filter (`LIKE`), Fast Moving / Low Stock charts | Yes |
| `category` | `Inventory` filter & badge, `Dashboard` low-stock table | `get_all_inventory`, `get_inventory_categories`, `add_inventory_item`, `update_inventory_item`, `get_inventory_in_stock`, `views/analytics.py` (fetched, unused) | Category filtering & search | Optional |
| `quantity` | `Inventory` card/form, `Orders` stock limit, `Dashboard` low-stock, `Analytics` | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `get_inventory_in_stock`, `get_current_stock`, `create_full_order` (`-= qty`), `get_dashboard_stats`, `views/analytics.py` | `low_stock` check (`< min_stock_level`), `SUM(quantity * price)`, out-of-stock count | Yes |
| `unit` | `Inventory` card/form, `Orders` cart/receipt/history, `Dashboard` low-stock, `Analytics` insight | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `get_inventory_in_stock`, `get_order_items_detail`, `views/analytics.py` | Unit label in UI | Yes |
| `price` | `Inventory` card/form, `Orders` cart/dropdown, `Dashboard` & `Analytics` stock value | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `get_inventory_in_stock`, `get_dashboard_stats`, `views/analytics.py` | `stock_value = SUM(quantity * price)`, `margin %`, order line totals | Yes |
| `cost` | `Inventory` card/form | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `views/analytics.py` (fetched, unused) | `profit_pct = (price - cost) / cost * 100` | Yes |
| `min_stock_level` | `Inventory` card/form, `Dashboard` low-stock table, `Analytics` Low Stock Warning chart | `get_all_inventory`, `add_inventory_item`, `update_inventory_item`, `get_dashboard_stats`, `views/analytics.py` | `quantity < min_stock_level` alert threshold | Yes |
| `created_at` | Not displayed in UI | Inserted via DB default | None | Metadata only |

### 4.4 `orders`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | `Orders` receipt/history, `Deliveries`, `My Deliveries`, `Dashboard` recent orders | `create_full_order`, `get_all_orders`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `record_delivery_outcome`, `views/analytics.py` | `COUNT(*)`, joins to `order_items`, `deliveries`, `payment_history` | Yes |
| `owner_id` | Session-scoped (not shown) | `create_full_order`, `get_all_orders`, `get_dashboard_stats`, `get_order_items_detail`, `get_all_deliveries_detailed`, `assign_delivery_to_worker`, `update_delivery_status_only`, `get_today_collections`, `get_payment_history_for_order`, `views/analytics.py` | Tenant isolation | Yes |
| `customer_id` | `Orders` retailer selector (input), joined for display in `Orders`/`Deliveries`/`Dashboard` | `create_full_order`, `get_all_orders`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `record_delivery_outcome`, `views/analytics.py` | Grouped for Top Customers revenue chart | Yes |
| `order_date` | `Orders` history, `Dashboard` recent orders, `Analytics` trends | `get_all_orders`, `views/analytics.py` (inserted via DB default) | Today/Weekly/Monthly sales, WoW growth, Best Revenue Day | Yes |
| `status` | `Orders` history badge, `Deliveries` (selected as `order_status`), `Dashboard` recent orders | `create_full_order` (`'Processing'`), `assign_delivery_to_worker` (`'Processing'`), `update_delivery_status_only` (`'Delivered'`), `record_delivery_outcome` (`'Delivered'`), `get_dashboard_stats`, `get_all_orders`, `views/analytics.py` | `pending_orders` count (`status='Pending'`) | Yes |
| `total_amount` | `Orders` history/banner, `Deliveries`, `My Deliveries`, `Dashboard` recent orders, `Analytics` | `create_full_order` (`SUM(qty * price)`), `get_all_orders`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `record_delivery_outcome`, `get_dashboard_stats`, `views/analytics.py` | Revenue (`SUM` where Paid), AOV, daily/weekly/monthly sales, customer balance deduction on `full` outcome | Yes |
| `payment_status` | `Orders` history, `Deliveries`, `My Deliveries`, `Dashboard` recent orders, `Analytics` | `create_full_order`, `record_delivery_outcome`, `get_all_orders`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `get_dashboard_stats`, `views/analytics.py` | Filters `total_revenue` (`='Paid'`), Payment Status pie chart | Yes |

### 4.5 `order_items`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | Not shown in UI | Internal PK | None | Yes |
| `order_id` | Indirectly via order receipt & history expanders | `create_full_order`, `get_order_items_detail`, `views/analytics.py` | Join to `orders` | Yes |
| `item_id` | Selected in `Orders` cart (`inv_map`) | `create_full_order`, `get_order_items_detail`, `views/analytics.py` | Grouped by `item_id` for Fast Moving Products & Hot Product insight | Yes |
| `quantity` | `Orders` qty input, cart, receipt, history | `create_full_order`, `get_order_items_detail`, `views/analytics.py` | `line_total = quantity * price_at_order`, stock deduction, `SUM(quantity)` sold | Yes |
| `price_at_order` | `Orders` receipt & history tables | `create_full_order`, `get_order_items_detail`, `views/analytics.py` | `line_total = quantity * price_at_order` | Yes |

### 4.6 `workers`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | Internal key for worker edit/delete & delivery dispatch | `get_all_workers`, `add_worker`, `update_worker`, `delete_worker`, `get_assignable_workers`, `assign_delivery_to_worker`, `get_worker_id_for_user`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `get_today_collections`, `get_worker_total_today`, `views/workers.py` | Worker scoping & joins | Yes |
| `owner_id` | Session-scoped (not shown) | All worker CRUD, `get_assignable_workers`, `get_worker_id_for_user`, `get_dashboard_stats`, `views/workers.py` | Tenant isolation | Yes |
| `name` | `Worker Panel` card/form, `Deliveries` dropdown & card, `Dashboard` worker collections | `get_all_workers`, `add_worker`, `update_worker`, `get_assignable_workers`, `get_all_deliveries_detailed`, `get_worker_id_for_user`, `get_today_collections`, `get_payment_history_for_order`, `views/workers.py` | Fallback matching when `workers.user_id` is NULL | Yes |
| `role` | `Worker Panel` card/form, `Deliveries` assign dropdown | `get_all_workers`, `add_worker`, `update_worker`, `get_assignable_workers`, `views/workers.py` | Role icon display | Yes |
| `status` | `Worker Panel` card/edit form | `get_all_workers`, `update_worker`, `get_assignable_workers`, `get_dashboard_stats`, `views/workers.py` | Active worker count & assignable filter (`status='Active'`) | Yes |
| `phone` | `Worker Panel` card/form | `get_all_workers`, `add_worker`, `update_worker`, `views/workers.py` | None | Optional |
| `worker_code` | `Worker Panel` banner/unlinked card, Register `Access Code` input | `generate_worker_code`, `add_worker`, `get_worker_by_code`, `views/workers.py` | Invite matching (`WK-XXXXXX`) | Yes (for onboarding) |
| `user_id` | `Worker Panel` (`Account linked` vs `Awaiting registration`), Register check | `get_worker_by_code`, `link_user_to_worker`, `get_worker_id_for_user`, `views/workers.py` | Links login user to worker profile | Yes (once registered) |

### 4.7 `deliveries`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | `Deliveries` expander header, `My Deliveries` form keys | `create_full_order`, `get_all_deliveries_detailed`, `assign_delivery_to_worker`, `update_delivery_status_only`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `record_delivery_outcome`, `views/analytics.py` | Join to `payment_history` | Yes |
| `order_id` | `Deliveries` & `My Deliveries` cards | `create_full_order`, `get_all_deliveries_detailed`, `assign_delivery_to_worker`, `update_delivery_status_only`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker`, `get_dashboard_stats`, `get_today_collections`, `views/analytics.py` | Tenant scoping via `orders.owner_id` | Yes |
| `worker_id` | `Deliveries` assign dropdown (input) / worker name display | `assign_delivery_to_worker`, `update_delivery_status_only` (`NULL` on reschedule), `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker` | Worker active/completed queue filter | Nullable until dispatched |
| `delivery_status` | `Deliveries` pills/tabs/expander, `My Deliveries` card/history, `Analytics` pie chart | `create_full_order` (`'Scheduled'`), `assign_delivery_to_worker` (`'Out for Delivery'`), `update_delivery_status_only`, `record_delivery_outcome` (`'Delivered'` / `'Failed'`), `get_dashboard_stats`, `get_today_collections`, `views/analytics.py` | Pending/delivered/failed counts & pie chart | Yes |
| `delivery_date` | `Deliveries` card, `My Deliveries` history card | `assign_delivery_to_worker`, `update_delivery_status_only`, `record_delivery_outcome`, `get_today_collections` (`DATE(delivery_date)`), `get_completed_deliveries_for_worker` | Today's delivered & failed counts | Nullable until dispatched/completed |
| `notes` | `Deliveries` card/form, `My Deliveries` history card | `update_delivery_status_only`, `record_delivery_outcome`, `get_all_deliveries_detailed`, `get_deliveries_for_worker`, `get_completed_deliveries_for_worker` | None | Optional |

### 4.8 `payment_history`
| Column | UI Location (Display / Form) | Backend Functions (Read / Insert / Update) | Calculations | Business Required |
|---|---|---|---|---|
| `id` | Not displayed in UI | `get_today_collections` (`COUNT(ph.id)`), `get_payment_history_for_order`, `views/analytics.py` | Delivery count per worker today | Yes |
| `order_id` | Indirectly via `get_payment_history_for_order` (unused in UI) | `record_delivery_outcome`, `get_today_collections`, `get_payment_history_for_order`, `views/analytics.py` | Tenant scoping via `orders.owner_id` | Yes |
| `delivery_id` | Not displayed in UI | `record_delivery_outcome`, `get_payment_history_for_order` | Traceability to delivery | Optional |
| `worker_id` | Indirectly via `Dashboard` worker collections | `record_delivery_outcome`, `get_today_collections`, `get_worker_total_today`, `get_payment_history_for_order` | Worker daily total & grouping | Nullable/Broken (`0` passed for owner) |
| `amount` | `Dashboard` Collected Today & worker breakdown, `My Deliveries` daily banner, `Analytics` Collection Rate | `record_delivery_outcome`, `get_today_collections` (`SUM`), `get_worker_total_today` (`SUM`), `get_payment_history_for_order`, `views/analytics.py` (`total_paid`) | `total_paid / (total_paid + pending_payments) * 100`, daily totals | Yes |
| `payment_mode` | `Deliveries` & `My Deliveries` selectbox (`Cash`/`UPI`/`Card`/`Cheque`) | `record_delivery_outcome`, `get_payment_history_for_order` | None (audit string) | Yes |
| `outcome` | Driven by 4 action buttons (`full`/`partial`/`none`/`failed`) | `record_delivery_outcome`, `get_payment_history_for_order` | Branching logic | Yes |
| `collected_at` | Not displayed directly in UI | `get_today_collections` (`DATE(collected_at)`), `get_worker_total_today`, `get_payment_history_for_order`, `views/analytics.py` | Daily date filtering | Yes |
| `notes` | `Deliveries` & `My Deliveries` inputs (partially lost) | `record_delivery_outcome` (auto-formatted string), `get_payment_history_for_order` | None | Optional |
