# OkCredit v2 — Phase 2 Implementation Documentation

> **Scope:** Core Wholesale Operations (Customers, Products, Inventory Stock Movements, Transactional Orders & Cancellations, Owner & Staff Delivery Management). Built atop the Phase 1 multi-tenant foundation without altering V1 files or resetting Phase 1 databases.

---

## 1. Database Architecture Additions (`20261222121536_phase2_wholesale_operations`)

### 1.1 Tenant Sequence Counters
- `tenants.next_order_seq` (`INTEGER DEFAULT 1`)
- `tenants.next_delivery_seq` (`INTEGER DEFAULT 1`)
Incremented atomically inside order creation transactions to produce collision-free per-tenant identifiers (`ORD-00001`, `DEL-00001`).

### 1.2 New Tables & Constraints
1. **`customers`** (`id`, `tenant_id`, `business_name`, `contact_person`, `phone`, `email`, `address`, `city`, `state`, `postal_code`, `credit_limit DECIMAL(12,2)`, `opening_balance DECIMAL(12,2)`, `is_active`, `created_at`, `updated_at`)
   - Check constraints: `credit_limit >= 0`, `opening_balance >= 0`.
   - Indexed on `(tenant_id)`, `(tenant_id, is_active)`, `(tenant_id, business_name)`.
2. **`products`** (`id`, `tenant_id`, `sku`, `name`, `description`, `category`, `unit`, `selling_price DECIMAL(12,2)`, `cost_price DECIMAL(12,2)`, `stock_qty INTEGER`, `min_stock_level INTEGER`, `is_active`, `created_at`, `updated_at`)
   - Unique per tenant: `UNIQUE(tenant_id, sku)`.
   - Check constraints: `selling_price >= 0`, `cost_price >= 0`, `stock_qty >= 0`, `min_stock_level >= 0`.
3. **`stock_movements`** (`id`, `tenant_id`, `product_id`, `movement_type`, `quantity`, `balance_after`, `reference_type`, `reference_id`, `notes`, `created_by`, `created_at`)
   - Immutable audit trail for `INITIAL_STOCK`, `STOCK_ADDITION`, `STOCK_REDUCTION`, `MANUAL_ADJUSTMENT`, `ORDER_DEDUCTION`, and `ORDER_CANCEL_RESTORE`.
   - Check constraints: `balance_after >= 0`, `quantity <> 0`.
   - FK `product_id -> products(id) ON DELETE RESTRICT`.
4. **`orders`** (`id`, `tenant_id`, `customer_id`, `order_number`, `status`, `subtotal_amount`, `discount_amount`, `total_amount`, `paid_amount`, `due_amount`, `payment_status`, `notes`, `cancellation_reason`, `cancelled_at`, `cancelled_by`, `created_by`, `created_at`, `updated_at`)
   - `UNIQUE(tenant_id, order_number)`; FK `customer_id -> customers(id) ON DELETE RESTRICT`.
   - Phase 2 orders initialize with `paid_amount = 0.00`, `due_amount = total_amount`, `payment_status = 'UNPAID'`.
5. **`order_items`** (`id`, `tenant_id`, `order_id`, `product_id`, `product_name_snapshot`, `sku_snapshot`, `unit_snapshot`, `quantity`, `unit_price`, `unit_cost_snapshot`, `line_total`)
   - Preserves historical product metadata and pricing snapshots regardless of subsequent product edits.
   - FK `product_id -> products(id) ON DELETE RESTRICT`.
6. **`deliveries`** (`id`, `tenant_id`, `order_id UNIQUE`, `delivery_number`, `assigned_staff_id -> users(id)`, `delivery_status`, `scheduled_at`, `dispatched_at`, `delivered_at`, `failed_at`, `notes`, `created_at`, `updated_at`)
   - `UNIQUE(tenant_id, delivery_number)`.

All six new tables have `ENABLE ROW LEVEL SECURITY` and tenant-isolation policies keyed to `app.current_tenant_id`.

---

## 2. Business Workflows & Policies

### 2.1 Customer Management & Credit Limit Policy
- **Dynamic Outstanding Balance (No Mutable `current_balance` Overwrite):**
  `outstandingBalance = customer.openingBalance + SUM(dueAmount of non-cancelled orders)`.
  Future Phase 3 `customer_ledger` entries will integrate directly into the `ledgerStructure` summary hook returned by `GET /api/v1/customers/:id`.
- **Zero / Unset Credit Limit Policy:**
  Customers with `credit_limit <= 0` are treated as **credit-unapproved** (`0.00` credit line). Any credit order with `due_amount > 0` is rejected with `400 CREDIT_LIMIT_NOT_SET` until an owner explicitly approves a positive credit limit.
- **Safe Deletion vs. Archival:**
  Customers with zero orders can be deleted permanently; customers with historical orders return `409 CUSTOMER_HAS_ORDERS` and should be deactivated (`is_active = false`).

### 2.2 Product & Inventory Workflow
- **SKU Normalization & Uniqueness:** SKUs are trimmed and uppercased and enforced `UNIQUE(tenant_id, sku)` in PostgreSQL.
- **Audited Stock Mutations:** `PATCH /api/v1/products/:id` never touches `stock_qty`. All stock changes run inside a `prisma.$transaction` using row-level `SELECT ... FOR UPDATE` locks via `POST /api/v1/inventory/movements`, preventing negative stock (`400 NEGATIVE_STOCK_FORBIDDEN`) and concurrent race errors.
- **Low-Stock Alerts:** Active products where `stock_qty < min_stock_level` appear in `GET /api/v1/inventory/alerts/low-stock` and Inventory alert banners.

### 2.3 Order Lifecycle & Concurrency Control
1. Inside `prisma.$transaction`:
   - Locks the target `customers` row (`FOR UPDATE`).
   - Locks all distinct requested `products` rows in deterministic sorted UUID order (`ORDER BY id ASC FOR UPDATE`) to eliminate deadlocks and prevent concurrent overselling.
   - Verifies customer and products belong to `req.tenantId` and are `is_active = true`.
   - Recalculates `subtotal`, `discount`, and `totalAmount` strictly server-side using `Prisma.Decimal`.
   - Validates `currentOutstanding + dueAmount <= creditLimit`.
   - Atomically allocates `ORD-XXXXX` and `DEL-XXXXX` via tenant sequence update.
   - Inserts `orders`, `order_items` snapshots, deducts `products.stock_qty`, appends `ORDER_DEDUCTION` `stock_movements`, and inserts an initial `SCHEDULED` delivery.
2. **Safe Order Cancellation (`POST /api/v1/orders/:id/cancel`):**
   - Requires cancellation reason (`min 3 chars`), owner role, and `status !== 'CANCELLED'` / `!== 'DELIVERED'` and delivery not in `DISPATCHED` / `IN_TRANSIT` / `DELIVERED`.
   - Double-checks absence of prior `ORDER_CANCEL_RESTORE` movements, restores stock via `ORDER_CANCEL_RESTORE`, marks `orders.status = 'CANCELLED'` and `deliveries.delivery_status = 'CANCELLED'` without deleting order history.

### 2.4 Delivery Workflow & State Machine
- **Valid States:** `SCHEDULED`, `DISPATCHED`, `IN_TRANSIT`, `DELIVERED`, `FAILED`, `CANCELLED`.
- **Owner Transitions:**
  - Assign/reassign active `STAFF` belonging strictly to the same tenant (`POST /deliveries/:id/assign`).
  - `SCHEDULED -> DISPATCHED` (requires assigned staff & non-cancelled order) or `CANCELLED`.
  - `DISPATCHED -> IN_TRANSIT | DELIVERED | FAILED`.
  - `IN_TRANSIT -> DELIVERED | FAILED`.
  - `FAILED -> SCHEDULED` (via `POST /deliveries/:id/reschedule`) or `CANCELLED`.
- **Staff Queue & Permitted Transitions:**
  - `GET /api/v1/deliveries/my` returns only deliveries where `assigned_staff_id = req.auth.userId AND tenant_id = req.tenantId`.
  - Staff may only transition their own assigned deliveries across `SCHEDULED -> DISPATCHED`, `DISPATCHED -> IN_TRANSIT | DELIVERED | FAILED`, `IN_TRANSIT -> DELIVERED | FAILED`.
  - Safe URL encoding (`encodeURIComponent`) is used for `tel:` and Google Maps navigation links.
  - Marking `FAILED` never alters `orders.due_amount` or `orders.payment_status`.

---

## 3. Known Limitations (Reserved for Phase 3 & Phase 4)
1. **No Payment Collection / Partial Settlements:** Newly created orders initialize as `UNPAID` (`paid_amount = 0`); payment receipts, allocations, and immutable `customer_ledger` transactions belong to Phase 3.
2. **No Analytics Charts or Reporting Exports:** Business analytics dashboards and financial exports belong to Phase 3.
3. **Production Hardening:** Non-owner PostgreSQL runtime role for RLS enforcement, security audit logs, Docker production multi-stage builds, and CI pipelines belong to Phase 4.
