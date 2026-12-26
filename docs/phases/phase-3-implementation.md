# OkCredit v2 — Phase 3 Implementation Guide & Policy Reference

> **Scope:** Financial Management, Immutable Customer Ledger, Payments & Multi-Order Allocations, Order Synchronization, Paid-Order Cancellations, Outstanding Balance Reconciliation, Financial Reports, and Analytics Dashboard.

---

## 1. Database Migration Details (`20261222130500_phase3_financial_ledger_and_payments`)

- **Forward-only evolution** atop Phase 1 (`init_phase1`, `postgres_rls_policies`) and Phase 2 (`phase2_wholesale_operations`):
  - Renames `"PaymentStatus"` enum value `'PARTIAL'` → `'PARTIALLY_PAID'` cleanly in-place via `ALTER TYPE ... RENAME VALUE`.
  - Adds `tenants.next_payment_seq` (`PAY-00001`), `orders.due_date`, `orders.cancellation_resolution`.
  - Enforces DB check constraints `orders_paid_lte_total` and `orders_paid_plus_due_eq_total` (`paid_amount + due_amount = total_amount`).
  - Creates 4 financial tables with `NUMERIC(12,2)` money precision, foreign keys (`ON DELETE RESTRICT` protecting history), unique idempotency constraints, RLS policies, and PostgreSQL immutability triggers (`prevent_financial_history_mutation`):
    1. `customer_ledger_entries`
    2. `payments`
    3. `payment_allocations` (`ALLOCATION` and `REVERSAL` rows linked via `reversed_allocation_id UNIQUE`)
    4. `payment_refunds`
  - Includes idempotent SQL backfill creating missing `OPENING_BALANCE` and `ORDER_DEBIT`/`REVERSAL` ledger rows for existing Phase 2 dev data prior to enabling row-level immutability triggers.

---

## 2. Ledger, Payment & Cancellation Policies

See [`docs/phase-3-financial-architecture.md`](../financial/phase-3-financial-architecture.md) for the complete mathematical invariants and canonical `FOR UPDATE` row-locking hierarchy (`customers` → `orders` → `deliveries` → `payments` → `products`).

### Key Operational Rules
1. **Order Creation Credit Enforcement:** Uses live reconciled customer ledger balance (`SUM(debit) - SUM(credit)`). Advance credit reduces balance and increases purchasing headroom; zero credit limit still rejects credit orders when resulting balance `> 0`.
2. **Duplicate Payment Protection:** `POST /api/v1/payments` supports `idempotencyKey` (body or `x-idempotency-key` header) guarded by both `FOR UPDATE` lookup and `UNIQUE(tenant_id, idempotency_key)` constraint, rejecting retries with `409 DUPLICATE_PAYMENT`.
3. **Paid Order Cancellation:** Plain cancellation of an order with `paid_amount > 0` returns `409 PAID_ORDER_REQUIRES_REVERSAL`. Owners explicitly choose:
   - `CREDIT_TO_BALANCE`: Issues `CREDIT_NOTE`, appends allocation `REVERSAL`, leaves original payment preserved and moves funds into customer's unallocated credit pool.
   - `REFUND_CUSTOMER`: Issues `CREDIT_NOTE`, appends allocation `REVERSAL`, creates immutable `payment_refunds` record, and posts a compensating `REVERSAL` debit entry.
4. **Reconciliation (`GET /api/v1/ledger/reconciliation`):** Verifies order equations, order allocations vs. `paid_amount`, payment allocation + refund conservation, and customer ledger balance parity without ever auto-mutating historical rows.

---

## 3. Manual Testing Walkthrough

1. Register an Owner account at `/register` (or log in at `/login`), create a Product (`initialStock: 25, sellingPrice: 1000, costPrice: 800`), and create a Customer with `openingBalance: 500` and `creditLimit: 25000`.
2. Open `/customers/:id/statement` to confirm the `OPENING_BALANCE` entry (`+500` debit, `balanceAfter = 500`). Try editing `openingBalance` in Customers to verify `OPENING_BALANCE_LOCKED`.
3. Create two orders in `/orders` (₹2,000 and ₹1,000), confirming stock deducts and customer ledger records two `ORDER_DEBIT` rows (`balanceAfter = 3500`).
4. Open `/payments/new`, select the customer, record a ₹1,200 `UPI` payment allocated manually across both orders (₹1,000 to Order #1, ₹200 to Order #2), then inspect `/payments/:id` and verify Order #1 is `PAID` and Order #2 is `PARTIALLY_PAID`.
5. Record an Advance `CASH` payment (`₹1,500`, `isAdvancePayment: true`, `UNALLOCATED`), verify unallocated credit appears on Payment Details, and apply part of it to Order #2 via **Apply Unallocated Credit**.
6. Cancel a partially paid `PENDING` order in `/orders`: verify plain cancellation prompts for `CREDIT_TO_BALANCE` vs `REFUND_CUSTOMER`, execute each on test orders, and confirm stock restores once and original payment rows remain intact.
7. Inspect `/overview` (KPI cards + 7 charts in Light & Dark modes), `/outstanding` (`Run Integrity Check` → 0 discrepancies), `/ledger`, `/customers/:id/statement`, and `/reports`.
