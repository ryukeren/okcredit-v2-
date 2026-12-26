-- Forward-only Phase 3 migration: Customer Ledger, Payments, Allocations, Refunds & Order Invariants
-- Safe against existing Phase 1 + Phase 2 data (renames enum value in-place and backfills ledger).

-- 1. Safely rename PaymentStatus.PARTIAL -> PARTIALLY_PAID without data loss
ALTER TYPE "PaymentStatus" RENAME VALUE 'PARTIAL' TO 'PARTIALLY_PAID';

-- 2. Create Phase 3 enums
CREATE TYPE "LedgerEntryType" AS ENUM (
    'OPENING_BALANCE',
    'ORDER_DEBIT',
    'PAYMENT_CREDIT',
    'CREDIT_NOTE',
    'DEBIT_ADJUSTMENT',
    'REVERSAL'
);

CREATE TYPE "LedgerReferenceType" AS ENUM (
    'CUSTOMER_OPENING',
    'ORDER',
    'ORDER_CANCELLATION',
    'PAYMENT',
    'PAYMENT_REFUND',
    'MANUAL_ADJUSTMENT'
);

CREATE TYPE "PaymentMethod" AS ENUM (
    'CASH',
    'UPI',
    'BANK_TRANSFER',
    'CHEQUE',
    'OTHER'
);

CREATE TYPE "AllocationEntryType" AS ENUM (
    'ALLOCATION',
    'REVERSAL'
);

-- 3. Extend existing tenants & orders tables cleanly
ALTER TABLE "tenants" ADD COLUMN "next_payment_seq" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "orders"
    ADD COLUMN "due_date" TIMESTAMPTZ,
    ADD COLUMN "cancellation_resolution" VARCHAR(40);

-- Enforce order paid + due accounting invariants at database level
ALTER TABLE "orders"
    ADD CONSTRAINT "orders_paid_lte_total" CHECK ("paid_amount" <= "total_amount"),
    ADD CONSTRAINT "orders_paid_plus_due_eq_total" CHECK ("paid_amount" + "due_amount" = "total_amount");

-- 4. Create immutable customer_ledger_entries
CREATE TABLE "customer_ledger_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "entry_type" "LedgerEntryType" NOT NULL,
    "debit_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "credit_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "balance_after" DECIMAL(12,2) NOT NULL,
    "reference_type" "LedgerReferenceType" NOT NULL,
    "reference_id" VARCHAR(64),
    "reference_number" VARCHAR(64),
    "idempotency_key" VARCHAR(128),
    "description" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_ledger_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ledger_debit_non_neg" CHECK ("debit_amount" >= 0),
    CONSTRAINT "ledger_credit_non_neg" CHECK ("credit_amount" >= 0),
    CONSTRAINT "ledger_one_sided_non_zero" CHECK (
        ("debit_amount" > 0 AND "credit_amount" = 0) OR
        ("credit_amount" > 0 AND "debit_amount" = 0)
    )
);

-- 5. Create payments
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "payment_number" VARCHAR(32) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "payment_reference" VARCHAR(120),
    "idempotency_key" VARCHAR(128),
    "is_advance_payment" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "recorded_by" UUID NOT NULL,
    "payment_date" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0)
);

-- 6. Create payment_allocations (append-only ALLOCATION and REVERSAL entries)
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "entry_type" "AllocationEntryType" NOT NULL DEFAULT 'ALLOCATION',
    "allocated_amount" DECIMAL(12,2) NOT NULL,
    "reversed_allocation_id" UUID,
    "notes" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_allocations_amount_positive" CHECK ("allocated_amount" > 0)
);

-- 7. Create payment_refunds (immutable refund log preserving original payment records)
CREATE TABLE "payment_refunds" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "order_id" UUID,
    "payment_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "refund_method" "PaymentMethod" NOT NULL,
    "refund_reference" VARCHAR(120),
    "reason" TEXT NOT NULL,
    "idempotency_key" VARCHAR(128),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_refunds_amount_positive" CHECK ("amount" > 0)
);

-- 8. Unique constraints & indexes
CREATE UNIQUE INDEX "customer_ledger_entries_tenant_id_idempotency_key_key" ON "customer_ledger_entries"("tenant_id", "idempotency_key");
CREATE INDEX "customer_ledger_entries_tenant_id_customer_id_created_at_idx" ON "customer_ledger_entries"("tenant_id", "customer_id", "created_at");
CREATE INDEX "customer_ledger_entries_tenant_id_entry_type_idx" ON "customer_ledger_entries"("tenant_id", "entry_type");
CREATE INDEX "customer_ledger_entries_reference_type_reference_id_idx" ON "customer_ledger_entries"("reference_type", "reference_id");

CREATE UNIQUE INDEX "payments_tenant_id_payment_number_key" ON "payments"("tenant_id", "payment_number");
CREATE UNIQUE INDEX "payments_tenant_id_idempotency_key_key" ON "payments"("tenant_id", "idempotency_key");
CREATE INDEX "payments_tenant_id_customer_id_payment_date_idx" ON "payments"("tenant_id", "customer_id", "payment_date");
CREATE INDEX "payments_tenant_id_payment_method_idx" ON "payments"("tenant_id", "payment_method");
CREATE INDEX "payments_tenant_id_payment_date_idx" ON "payments"("tenant_id", "payment_date");

CREATE UNIQUE INDEX "payment_allocations_reversed_allocation_id_key" ON "payment_allocations"("reversed_allocation_id");
CREATE INDEX "payment_allocations_tenant_id_payment_id_idx" ON "payment_allocations"("tenant_id", "payment_id");
CREATE INDEX "payment_allocations_tenant_id_order_id_idx" ON "payment_allocations"("tenant_id", "order_id");
CREATE INDEX "payment_allocations_tenant_id_entry_type_idx" ON "payment_allocations"("tenant_id", "entry_type");

CREATE UNIQUE INDEX "payment_refunds_tenant_id_idempotency_key_key" ON "payment_refunds"("tenant_id", "idempotency_key");
CREATE INDEX "payment_refunds_tenant_id_customer_id_idx" ON "payment_refunds"("tenant_id", "customer_id");
CREATE INDEX "payment_refunds_tenant_id_order_id_idx" ON "payment_refunds"("tenant_id", "order_id");
CREATE INDEX "payment_refunds_tenant_id_payment_id_idx" ON "payment_refunds"("tenant_id", "payment_id");

-- 9. Foreign keys
ALTER TABLE "customer_ledger_entries"
    ADD CONSTRAINT "customer_ledger_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "customer_ledger_entries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "customer_ledger_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments"
    ADD CONSTRAINT "payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "payments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_allocations"
    ADD CONSTRAINT "payment_allocations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_allocations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_allocations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_allocations_reversed_allocation_id_fkey" FOREIGN KEY ("reversed_allocation_id") REFERENCES "payment_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_refunds"
    ADD CONSTRAINT "payment_refunds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_refunds_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "payment_refunds_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 10. Idempotent ledger backfill for any existing Phase 2 customers & orders (runs before immutability trigger)
INSERT INTO "customer_ledger_entries" (
    "id", "tenant_id", "customer_id", "entry_type", "debit_amount", "credit_amount",
    "balance_after", "reference_type", "reference_id", "reference_number",
    "idempotency_key", "description", "created_by", "created_at"
)
SELECT
    gen_random_uuid(),
    c."tenant_id",
    c."id",
    'OPENING_BALANCE'::"LedgerEntryType",
    c."opening_balance",
    0,
    c."opening_balance",
    'CUSTOMER_OPENING'::"LedgerReferenceType",
    c."id"::text,
    'OPENING',
    'opening_balance:' || c."id"::text,
    'Opening balance carried forward for ' || c."business_name",
    (
        SELECT u."id" FROM "users" u
        WHERE u."tenant_id" = c."tenant_id"
        ORDER BY CASE WHEN u."role" = 'OWNER' THEN 0 ELSE 1 END, u."created_at" ASC
        LIMIT 1
    ),
    c."created_at"
FROM "customers" c
WHERE c."opening_balance" > 0
  AND EXISTS (SELECT 1 FROM "users" u WHERE u."tenant_id" = c."tenant_id")
ON CONFLICT ("tenant_id", "idempotency_key") DO NOTHING;

INSERT INTO "customer_ledger_entries" (
    "id", "tenant_id", "customer_id", "entry_type", "debit_amount", "credit_amount",
    "balance_after", "reference_type", "reference_id", "reference_number",
    "idempotency_key", "description", "created_by", "created_at"
)
SELECT
    gen_random_uuid(),
    o."tenant_id",
    o."customer_id",
    'ORDER_DEBIT'::"LedgerEntryType",
    o."total_amount",
    0,
    0,
    'ORDER'::"LedgerReferenceType",
    o."id"::text,
    o."order_number",
    'order_debit:' || o."id"::text,
    'Invoice debit for order ' || o."order_number",
    o."created_by",
    o."created_at"
FROM "orders" o
WHERE o."total_amount" > 0
ON CONFLICT ("tenant_id", "idempotency_key") DO NOTHING;

INSERT INTO "customer_ledger_entries" (
    "id", "tenant_id", "customer_id", "entry_type", "debit_amount", "credit_amount",
    "balance_after", "reference_type", "reference_id", "reference_number",
    "idempotency_key", "description", "created_by", "created_at"
)
SELECT
    gen_random_uuid(),
    o."tenant_id",
    o."customer_id",
    'REVERSAL'::"LedgerEntryType",
    0,
    o."total_amount",
    0,
    'ORDER_CANCELLATION'::"LedgerReferenceType",
    o."id"::text,
    o."order_number",
    'order_cancel_reversal:' || o."id"::text,
    'Order cancellation reversal for ' || o."order_number",
    COALESCE(o."cancelled_by", o."created_by"),
    COALESCE(o."cancelled_at", o."updated_at")
FROM "orders" o
WHERE o."status" = 'CANCELLED' AND o."total_amount" > 0
ON CONFLICT ("tenant_id", "idempotency_key") DO NOTHING;

WITH running AS (
    SELECT
        "id",
        SUM("debit_amount" - "credit_amount") OVER (
            PARTITION BY "customer_id"
            ORDER BY "created_at" ASC, "id" ASC
        ) AS computed_balance
    FROM "customer_ledger_entries"
)
UPDATE "customer_ledger_entries" e
SET "balance_after" = r.computed_balance
FROM running r
WHERE e."id" = r."id";

-- 11. Immutability protection: reject UPDATE/DELETE on historical financial tables
CREATE OR REPLACE FUNCTION "prevent_financial_history_mutation"()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Historical financial records in "%" are immutable and cannot be modified or deleted.', TG_TABLE_NAME
        USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_immutable_customer_ledger"
    BEFORE UPDATE OR DELETE ON "customer_ledger_entries"
    FOR EACH ROW EXECUTE FUNCTION "prevent_financial_history_mutation"();

CREATE TRIGGER "trg_immutable_payments"
    BEFORE UPDATE OR DELETE ON "payments"
    FOR EACH ROW EXECUTE FUNCTION "prevent_financial_history_mutation"();

CREATE TRIGGER "trg_immutable_payment_allocations"
    BEFORE UPDATE OR DELETE ON "payment_allocations"
    FOR EACH ROW EXECUTE FUNCTION "prevent_financial_history_mutation"();

CREATE TRIGGER "trg_immutable_payment_refunds"
    BEFORE UPDATE OR DELETE ON "payment_refunds"
    FOR EACH ROW EXECUTE FUNCTION "prevent_financial_history_mutation"();

-- 12. Defense-in-depth PostgreSQL Row-Level Security policies for Phase 3 financial tables
ALTER TABLE "customer_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_refunds" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "customer_ledger_entries_tenant_isolation" ON "customer_ledger_entries"
    USING (NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL OR "tenant_id"::text = current_setting('app.current_tenant_id', true));

CREATE POLICY "payments_tenant_isolation" ON "payments"
    USING (NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL OR "tenant_id"::text = current_setting('app.current_tenant_id', true));

CREATE POLICY "payment_allocations_tenant_isolation" ON "payment_allocations"
    USING (NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL OR "tenant_id"::text = current_setting('app.current_tenant_id', true));

CREATE POLICY "payment_refunds_tenant_isolation" ON "payment_refunds"
    USING (NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL OR "tenant_id"::text = current_setting('app.current_tenant_id', true));
