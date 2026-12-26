# OkCredit v2 — Complete Prisma Schema Reference (Phases 1–4)

Source of truth: [`backend/prisma/schema.prisma`](../../backend/prisma/schema.prisma)

## 1. Migrations Applied (Forward-Only)
1. `20261222115406_init_phase1` — `tenants`, `users`, `sessions`, `staff_invitations`
2. `20261222120500_postgres_rls_policies` — Row-Level Security on Phase 1 tenant-scoped tables
3. `20261222121536_phase2_wholesale_operations` — `customers`, `products`, `stock_movements`, `orders`, `order_items`, `deliveries`, tenant order/delivery counters, domain CHECKs, RLS policies
4. `20261222130500_phase3_financial_ledger_and_payments` — `PaymentStatus.PARTIALLY_PAID` rename, `tenants.next_payment_seq`, `orders.due_date`, `orders.cancellation_resolution`, order sum/due CHECKs, `customer_ledger_entries`, `payments`, `payment_allocations`, `payment_refunds`, immutability triggers, idempotent backfill, RLS policies
5. `20261222140000_phase4_security_rls_audit_indexes` — `audit_logs` table + append-only `prevent_audit_log_mutation` trigger, 13 composite performance indexes, restricted `okcredit_runtime` role, `FORCE ROW LEVEL SECURITY` fail-closed policies on all 15 public tables, and 4 `SECURITY DEFINER` pre-auth resolvers

## 2. Enums
- `UserRole`: `OWNER`, `STAFF`
- `InvitationStatus`: `PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED`
- `StockMovementType`: `INITIAL_STOCK`, `STOCK_ADDITION`, `STOCK_REDUCTION`, `MANUAL_ADJUSTMENT`, `ORDER_DEDUCTION`, `ORDER_CANCEL_RESTORE`
- `StockReferenceType`: `PRODUCT_INIT`, `INVENTORY_MANUAL`, `ORDER`, `ORDER_CANCELLATION`
- `OrderStatus`: `PENDING`, `PROCESSING`, `DELIVERED`, `CANCELLED`
- `PaymentStatus`: `UNPAID`, `PARTIALLY_PAID`, `PAID`
- `DeliveryStatus`: `SCHEDULED`, `DISPATCHED`, `IN_TRANSIT`, `DELIVERED`, `FAILED`, `CANCELLED`
- `LedgerEntryType`: `OPENING_BALANCE`, `ORDER_DEBIT`, `PAYMENT_CREDIT`, `CREDIT_NOTE`, `DEBIT_ADJUSTMENT`, `REVERSAL`
- `LedgerReferenceType`: `CUSTOMER_OPENING`, `ORDER`, `ORDER_CANCELLATION`, `PAYMENT`, `PAYMENT_REFUND`, `MANUAL_ADJUSTMENT`
- `PaymentMethod`: `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`
- `AllocationEntryType`: `ALLOCATION`, `REVERSAL`

## 3. Models Summary (15 Public Tables)
| Table | Purpose | Key Integrity Controls |
|---|---|---|
| `tenants` | Isolated wholesale workspace & sequence counters | `UNIQUE(slug)`, `next_order_seq`, `next_delivery_seq`, `next_payment_seq` |
| `users` | Workspace owners & staff members | Argon2id `password_hash`, `UNIQUE(username)`, `UNIQUE(email)`, RLS |
| `sessions` | Server-managed HTTP-only cookie sessions | `UNIQUE(token_hash)`, `csrf_token`, `revoked_at`, RLS |
| `staff_invitations` | Single-use expiring staff onboarding tokens | `UNIQUE(token_hash)`, `expires_at`, RLS |
| `customers` | Retailer accounts & credit boundaries | `NUMERIC(12,2)` `credit_limit >= 0`, `opening_balance >= 0`, RLS |
| `products` | SKU catalog & live inventory balance | `UNIQUE(tenant_id, sku)`, non-negative prices & stock CHECKs, RLS |
| `stock_movements` | Immutable inventory change log | `quantity <> 0`, `balance_after >= 0`, RLS |
| `orders` | Wholesale sales invoices & sync status | `UNIQUE(tenant_id, order_number)`, `paid + due = total`, `paid <= total`, RLS |
| `order_items` | Historical product/price line snapshots | `quantity > 0`, `ON DELETE RESTRICT` on `product_id`, RLS |
| `deliveries` | Order fulfillment tracking | `UNIQUE(order_id)`, `UNIQUE(tenant_id, delivery_number)`, RLS |
| `customer_ledger_entries` | Append-only financial ledger (`DR`/`CR`) | One-sided non-zero CHECK, `UNIQUE(tenant_id, idempotency_key)`, update/delete trigger, RLS |
| `payments` | Customer payment receipts | `amount > 0`, `UNIQUE(tenant_id, payment_number)`, `UNIQUE(tenant_id, idempotency_key)`, trigger, RLS |
| `payment_allocations` | Immutable allocation & reversal links | `allocated_amount > 0`, `UNIQUE(reversed_allocation_id)`, trigger, RLS |
| `payment_refunds` | Refund payouts preserving payment rows | `amount > 0`, `UNIQUE(tenant_id, idempotency_key)`, trigger, FORCE RLS |
| `audit_logs` | Append-only security & activity trail | Redacted JSONB metadata, `UNIQUE(tenant_id, idempotency_key)`, update/delete trigger, `SELECT/INSERT` only for runtime role, FORCE RLS |
