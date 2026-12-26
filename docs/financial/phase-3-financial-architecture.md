# OkCredit v2 — Phase 3 Financial Architecture, Schema & Invariants

> **Scope:** Customer Financial Ledger (`customer_ledger_entries`), Payments & Allocations (`payments`, `payment_allocations`, `payment_refunds`), Order Payment Synchronization, Paid-Order Cancellation Reversals, Outstanding Balance Reconciliation, Financial Reports, and Analytics.

---

## 1. Migration & Data-Compatibility Risk Analysis

Before adding Phase 3 tables to the existing Phase 1 + Phase 2 PostgreSQL databases (`okcredit_v2_dev` and `okcredit_v2_test`), the following compatibility risks were identified and mitigated:

1. **`PaymentStatus` Enum Rename (`PARTIAL` → `PARTIALLY_PAID`):**
   - Phase 2 defined `"PaymentStatus"` with `('UNPAID', 'PARTIAL', 'PAID')`.
   - Phase 3 requires `('UNPAID', 'PARTIALLY_PAID', 'PAID')`.
   - **Mitigation:** Forward-only migration executes `ALTER TYPE "PaymentStatus" RENAME VALUE 'PARTIAL' TO 'PARTIALLY_PAID';` (PostgreSQL 12+ transaction-safe), migrating any existing rows cleanly without dropping types or tables.

2. **Existing Customers & Non-Cancelled Orders Without Ledger Rows:**
   - Phase 2 created customers and orders before `customer_ledger_entries` existed.
   - **Mitigation:** Forward-only migration performs an idempotent backfill using deterministic `idempotency_key` values:
     - `opening_balance:<customer_id>` for any existing `customers` with `opening_balance > 0`.
     - `order_debit:<order_id>` for existing non-cancelled `orders` with `total_amount > 0`, and matched `order_debit:<order_id>` + `order_cancel_reversal:<order_id>` pairs for any existing cancelled `orders` with `total_amount > 0`.
   - Re-computing running `balance_after` during backfill ensures pre-existing Phase 2 data reconciles immediately against the Phase 3 ledger.

3. **Order Financial Check Constraints on Legacy Rows:**
   - Adding `CHECK ("paid_amount" <= "total_amount")` and `CHECK ("paid_amount" + "due_amount" = "total_amount")` requires all existing rows to satisfy `paid + due = total`.
   - Phase 2 initialized every order with `paid_amount = 0` and `due_amount = total_amount`, so all existing rows pass this constraint without rewrite.

---

## 2. Ledger Accounting Rules (`customer_ledger_entries`)

- **Accounting Sign Convention:**
  - `debit_amount > 0, credit_amount = 0` → **increases** customer receivable balance (`OPENING_BALANCE`, `ORDER_DEBIT`, `DEBIT_ADJUSTMENT`, refund `REVERSAL`).
  - `credit_amount > 0, debit_amount = 0` → **decreases** customer receivable balance (`PAYMENT_CREDIT`, `CREDIT_NOTE`, order-cancellation `REVERSAL`).
- **Immutability Enforcement:**
  - DB engine `BEFORE UPDATE OR DELETE` trigger (`prevent_financial_history_mutation`) rejects modifications or row deletions on `customer_ledger_entries`, `payments`, `payment_allocations`, and `payment_refunds`.
  - Repository exposes append-only inserts; corrections require compensating reversal or adjustment entries.
- **Exact-Once Idempotency:**
  - `UNIQUE (tenant_id, idempotency_key)` prevents duplicate ledger postings (`opening_balance:<id>`, `order_debit:<id>`, `order_cancel_credit_note:<id>`, `payment_credit:<id>`, `refund_debit:<id>`, or caller-supplied keys).
- **Opening Balance Protection:**
  - New customers with `opening_balance > 0` atomically receive an `OPENING_BALANCE` ledger entry.
  - Once any ledger entry exists for a customer, `PATCH /customers/:id` rejects direct edits to `opening_balance` (`400 OPENING_BALANCE_LOCKED`). Any adjustment must be recorded via explicit ledger adjustment (`DEBIT_ADJUSTMENT` or `CREDIT_NOTE`).

---

## 3. Payment & Allocation Rules (`payments`, `payment_allocations`, `payment_refunds`)

1. All monetary values use `NUMERIC(12, 2)` and `Prisma.Decimal` arithmetic.
2. **Payment Methods:** `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`.
3. **Standard vs. Advance Payment Guard:**
   - Standard payments (`is_advance_payment = false`) cannot exceed the customer's positive `currentOutstanding` (`400 PAYMENT_EXCEEDS_OUTSTANDING`).
   - Advance payments (`is_advance_payment = true`) may exceed `currentOutstanding`; any excess over order allocations becomes **Unallocated Customer Credit**.
4. **Allocation Conservation Invariants:**
   - `SUM(allocations) <= payment.amount` (`400 OVER_ALLOCATION`).
   - For each allocated order: `0 < allocation <= order.due_amount` (`400 ALLOCATION_EXCEEDS_DUE`).
   - All target orders must belong to `(tenant_id, customer_id)` and have `status != 'CANCELLED'`.
5. **Re-Allocating Unallocated Credit:**
   - Unallocated portions of existing payments may later be allocated to open orders via `POST /payments/:id/allocate` without creating duplicate cash receipts or ledger credits (because the original `PAYMENT_CREDIT` already credited the customer ledger when received).
6. **Concurrency Lock Ordering:**
   - All financial write transactions lock PostgreSQL rows (`FOR UPDATE`) in strict canonical order:
     `customers` → `orders (ORDER BY id ASC)` → `deliveries` → `payments` → `products (ORDER BY id ASC)`
     eliminating circular deadlocks across simultaneous payments, allocations, orders, and cancellations.

---

## 4. Order Sync & Paid-Order Cancellation Policy

1. **Order Financial Invariants (DB CHECK Constraints):**
   - `paid_amount >= 0`, `due_amount >= 0`, `total_amount >= 0`
   - `paid_amount <= total_amount`
   - `paid_amount + due_amount = total_amount`
   - `payment_status`: `'UNPAID'` (`paid = 0`), `'PARTIALLY_PAID'` (`0 < paid < total`), `'PAID'` (`paid = total`).
2. **Cancelling Paid / Partially Paid Orders (`POST /orders/:id/cancel`):**
   - Unpaid orders (`paid_amount = 0`): Require cancellation `reason`. Append `REVERSAL` credit (`total_amount`) to customer ledger, restore stock once (`ORDER_CANCEL_RESTORE`), cancel delivery, mark `status = 'CANCELLED'`.
   - Orders with `paid_amount > 0`: Reject plain cancellation with `409 PAID_ORDER_REQUIRES_REVERSAL`. Require explicit `resolution`:
     - **`CREDIT_TO_BALANCE`:** Appends `CREDIT_NOTE` (`credit = total_amount`) to `customer_ledger_entries`, appends immutable `REVERSAL` rows in `payment_allocations` (releasing allocated payment funds back into customer's unallocated advance credit), preserves the original `payments` row untouched, resets order `paid_amount = 0, due_amount = total_amount, payment_status = 'UNPAID'` (excluded from receivables as `status = 'CANCELLED'`), and restores stock once.
     - **`REFUND_CUSTOMER`:** Performs all steps above **plus** records immutable `payment_refunds` row(s) with chosen `refundMethod`/`refundReference` and appends a `REVERSAL` debit (`amount = refunded_amount`) to `customer_ledger_entries`, preserving gross payment history while netting collections and settling the customer balance cleanly.
   - `reversed_allocation_id` unique FK constraint prevents reversing any allocation more than once.

---

## 5. Single Reconciled Balance Formula

Every module (Customer Details, Order Creation Credit-Limit Check, Financial Reports, Reconciliation Service) computes customer financial position from the **same unified ledger math**:

$$\text{netLedgerBalance} = \sum \text{debit\_amount} - \sum \text{credit\_amount}$$
$$\text{currentOutstanding} = \max(0, \text{netLedgerBalance})$$
$$\text{unallocatedPaymentCredit} = \sum \text{payments.amount} - \sum \text{active\_order\_allocations} - \sum \text{payment\_refunds.amount}$$
$$\text{availableCredit} = \max(0, \text{credit\_limit} - \text{netLedgerBalance})$$

- **Zero-limit customer with advance credit:** Credit orders remain blocked if `credit_limit <= 0 AND (netLedgerBalance + orderTotal) > 0`; prepaid advance up to the customer's credit balance may cover purchases without extending credit.
- **Reconciliation Service (`GET /api/v1/reconciliation`):** Verifies Order Invariants, Order Allocations vs. `orders.paid_amount`, Payment Conservation, and Customer Ledger vs. Operational Subledgers without automatically rewriting historical records.
