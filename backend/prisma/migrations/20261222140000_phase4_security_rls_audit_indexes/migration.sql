-- Phase 4: Production Readiness — Audit Logging, Composite Performance Indexes,
-- Restricted Non-Owner Runtime Role, and Strict Fail-Closed PostgreSQL Row-Level Security (RLS)

-- 1. Create audit_logs table (append-only security & business activity ledger)
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(64),
    "correlation_id" VARCHAR(64),
    "idempotency_key" VARCHAR(128),
    "ip_address" VARCHAR(64),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "audit_logs_tenant_id_idempotency_key_key" ON "audit_logs"("tenant_id", "idempotency_key");
CREATE INDEX "audit_logs_tenant_id_created_at_idx" ON "audit_logs"("tenant_id", "created_at");
CREATE INDEX "audit_logs_tenant_id_action_created_at_idx" ON "audit_logs"("tenant_id", "action", "created_at");
CREATE INDEX "audit_logs_tenant_id_entity_type_created_at_idx" ON "audit_logs"("tenant_id", "entity_type", "created_at");
CREATE INDEX "audit_logs_tenant_id_user_id_created_at_idx" ON "audit_logs"("tenant_id", "user_id", "created_at");
CREATE INDEX "audit_logs_correlation_id_idx" ON "audit_logs"("correlation_id");

ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce append-only immutability on audit_logs (owners/users can only inspect, never mutate or delete)
CREATE OR REPLACE FUNCTION "prevent_audit_log_mutation"()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit log records in "%" are append-only and cannot be modified or deleted.', TG_TABLE_NAME
        USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_immutable_audit_logs"
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION "prevent_audit_log_mutation"();

-- 2. Phase 4E: Composite performance indexes for high-volume paginated & filtered queries
CREATE INDEX IF NOT EXISTS "customers_tenant_id_created_at_idx" ON "customers"("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "customers_tenant_id_is_active_business_name_idx" ON "customers"("tenant_id", "is_active", "business_name");

CREATE INDEX IF NOT EXISTS "products_tenant_id_is_active_name_idx" ON "products"("tenant_id", "is_active", "name");
CREATE INDEX IF NOT EXISTS "products_tenant_id_category_name_idx" ON "products"("tenant_id", "category", "name");
CREATE INDEX IF NOT EXISTS "products_tenant_id_stock_qty_min_stock_level_idx" ON "products"("tenant_id", "stock_qty", "min_stock_level");

CREATE INDEX IF NOT EXISTS "orders_tenant_id_payment_status_idx" ON "orders"("tenant_id", "payment_status");
CREATE INDEX IF NOT EXISTS "orders_tenant_id_status_created_at_idx" ON "orders"("tenant_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "orders_tenant_id_customer_id_created_at_idx" ON "orders"("tenant_id", "customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "orders_tenant_id_due_date_idx" ON "orders"("tenant_id", "due_date");

CREATE INDEX IF NOT EXISTS "deliveries_tenant_id_scheduled_at_idx" ON "deliveries"("tenant_id", "scheduled_at");
CREATE INDEX IF NOT EXISTS "deliveries_tenant_id_created_at_idx" ON "deliveries"("tenant_id", "created_at");

CREATE INDEX IF NOT EXISTS "customer_ledger_entries_tenant_id_created_at_idx" ON "customer_ledger_entries"("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "payments_tenant_id_created_at_idx" ON "payments"("tenant_id", "created_at");

-- 3. Phase 4B: Create restricted non-superuser, non-owner runtime role
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'okcredit_runtime') THEN
        CREATE ROLE okcredit_runtime
            LOGIN
            PASSWORD 'okcredit_runtime_local_2026'
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOREPLICATION
            NOBYPASSRLS;
    ELSE
        ALTER ROLE okcredit_runtime
            LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOREPLICATION
            NOBYPASSRLS;
    END IF;
END
$$;

-- Least-privilege table & schema permissions for runtime role (separate from migration owner role)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO okcredit_runtime;

GRANT SELECT, UPDATE ON "tenants" TO okcredit_runtime;

GRANT SELECT, INSERT, UPDATE ON
    "users",
    "sessions",
    "staff_invitations",
    "customers",
    "products",
    "stock_movements",
    "orders",
    "order_items",
    "deliveries"
TO okcredit_runtime;

-- Append-only financial & audit tables: SELECT + INSERT only (never UPDATE or DELETE)
GRANT SELECT, INSERT ON
    "customer_ledger_entries",
    "payments",
    "payment_allocations",
    "payment_refunds",
    "audit_logs"
TO okcredit_runtime;

-- Controlled cleanup privileges only on explicitly deletable lifecycle tables
GRANT DELETE ON
    "customers",
    "products",
    "stock_movements",
    "sessions"
TO okcredit_runtime;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO okcredit_runtime;

-- 4. Phase 4B: Strict Fail-Closed RLS (FORCE ROW LEVEL SECURITY + empty setting denies access)
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenants_tenant_isolation" ON "tenants";
CREATE POLICY "tenants_tenant_isolation" ON "tenants"
    USING ("id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "users_tenant_isolation" ON "users";
CREATE POLICY "users_tenant_isolation" ON "users"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sessions_tenant_isolation" ON "sessions";
CREATE POLICY "sessions_tenant_isolation" ON "sessions"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "staff_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_invitations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "invitations_tenant_isolation" ON "staff_invitations";
DROP POLICY IF EXISTS "staff_invitations_tenant_isolation" ON "staff_invitations";
CREATE POLICY "staff_invitations_tenant_isolation" ON "staff_invitations"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customers_tenant_isolation" ON "customers";
CREATE POLICY "customers_tenant_isolation" ON "customers"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "products_tenant_isolation" ON "products";
CREATE POLICY "products_tenant_isolation" ON "products"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_movements" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stock_movements_tenant_isolation" ON "stock_movements";
CREATE POLICY "stock_movements_tenant_isolation" ON "stock_movements"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "orders_tenant_isolation" ON "orders";
CREATE POLICY "orders_tenant_isolation" ON "orders"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_items" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "order_items_tenant_isolation" ON "order_items";
CREATE POLICY "order_items_tenant_isolation" ON "order_items"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deliveries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deliveries_tenant_isolation" ON "deliveries";
CREATE POLICY "deliveries_tenant_isolation" ON "deliveries"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "customer_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_ledger_entries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customer_ledger_entries_tenant_isolation" ON "customer_ledger_entries";
CREATE POLICY "customer_ledger_entries_tenant_isolation" ON "customer_ledger_entries"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payments_tenant_isolation" ON "payments";
CREATE POLICY "payments_tenant_isolation" ON "payments"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payment_allocations_tenant_isolation" ON "payment_allocations";
CREATE POLICY "payment_allocations_tenant_isolation" ON "payment_allocations"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "payment_refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_refunds" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payment_refunds_tenant_isolation" ON "payment_refunds";
CREATE POLICY "payment_refunds_tenant_isolation" ON "payment_refunds"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "audit_logs_tenant_isolation" ON "audit_logs";
CREATE POLICY "audit_logs_tenant_isolation" ON "audit_logs"
    USING ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
    WITH CHECK ("tenant_id"::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

-- 5. Minimal Pre-Auth SECURITY DEFINER Resolvers (allow pre-auth identity/session/invite lookups
--    while keeping arbitrary table scans blocked when app.current_tenant_id is unset)

CREATE OR REPLACE FUNCTION "app_auth_register_tenant_owner"(
    p_business_name TEXT,
    p_slug TEXT,
    p_full_name TEXT,
    p_username TEXT,
    p_email TEXT,
    p_phone TEXT,
    p_password_hash TEXT
)
RETURNS TABLE (
    tenant_id UUID,
    business_name VARCHAR,
    slug VARCHAR,
    tenant_is_active BOOLEAN,
    tenant_created_at TIMESTAMPTZ,
    user_id UUID,
    username VARCHAR,
    email VARCHAR,
    full_name VARCHAR,
    phone VARCHAR,
    role TEXT,
    staff_title VARCHAR,
    user_is_active BOOLEAN,
    last_login_at TIMESTAMPTZ,
    user_created_at TIMESTAMPTZ,
    user_updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tenant_id UUID;
    v_user_id UUID;
BEGIN
    INSERT INTO "tenants" ("id", "business_name", "slug", "is_active", "created_at", "updated_at")
    VALUES (gen_random_uuid(), p_business_name, p_slug, true, NOW(), NOW())
    RETURNING "tenants"."id" INTO v_tenant_id;

    INSERT INTO "users" (
        "id", "tenant_id", "username", "email", "password_hash",
        "full_name", "phone", "role", "staff_title", "is_active", "created_at", "updated_at"
    )
    VALUES (
        gen_random_uuid(), v_tenant_id, p_username, p_email, p_password_hash,
        p_full_name, p_phone, 'OWNER'::"UserRole", 'Owner', true, NOW(), NOW()
    )
    RETURNING "users"."id" INTO v_user_id;

    -- Bind tenant context inside current transaction so session & audit creation pass strict RLS
    PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

    RETURN QUERY
    SELECT
        t."id",
        t."business_name",
        t."slug",
        t."is_active",
        t."created_at",
        u."id",
        u."username",
        u."email",
        u."full_name",
        u."phone",
        u."role"::text,
        u."staff_title",
        u."is_active",
        u."last_login_at",
        u."created_at",
        u."updated_at"
    FROM "tenants" t
    INNER JOIN "users" u ON u."tenant_id" = t."id"
    WHERE t."id" = v_tenant_id AND u."id" = v_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION "app_auth_find_user_for_login"(p_identifier TEXT)
RETURNS TABLE (
    id UUID,
    tenant_id UUID,
    username VARCHAR,
    email VARCHAR,
    password_hash TEXT,
    full_name VARCHAR,
    phone VARCHAR,
    role TEXT,
    staff_title VARCHAR,
    is_active BOOLEAN,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ,
    tenant_business_name VARCHAR,
    tenant_slug VARCHAR,
    tenant_is_active BOOLEAN,
    tenant_created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        u."id",
        u."tenant_id",
        u."username",
        u."email",
        u."password_hash",
        u."full_name",
        u."phone",
        u."role"::text,
        u."staff_title",
        u."is_active",
        u."last_login_at",
        u."created_at",
        t."business_name" AS tenant_business_name,
        t."slug" AS tenant_slug,
        t."is_active" AS tenant_is_active,
        t."created_at" AS tenant_created_at
    FROM "users" u
    INNER JOIN "tenants" t ON t."id" = u."tenant_id"
    WHERE u."username" = LOWER(TRIM(p_identifier))
       OR u."email" = LOWER(TRIM(p_identifier))
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION "app_auth_find_session_by_token_hash"(p_token_hash TEXT)
RETURNS TABLE (
    session_id UUID,
    tenant_id UUID,
    csrf_token VARCHAR,
    last_seen_at TIMESTAMPTZ,
    user_id UUID,
    user_tenant_id UUID,
    username VARCHAR,
    email VARCHAR,
    full_name VARCHAR,
    phone VARCHAR,
    role TEXT,
    staff_title VARCHAR,
    user_is_active BOOLEAN,
    last_login_at TIMESTAMPTZ,
    user_created_at TIMESTAMPTZ,
    tenant_business_name VARCHAR,
    tenant_slug VARCHAR,
    tenant_is_active BOOLEAN,
    tenant_created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        s."id" AS session_id,
        s."tenant_id",
        s."csrf_token",
        s."last_seen_at",
        u."id" AS user_id,
        u."tenant_id" AS user_tenant_id,
        u."username",
        u."email",
        u."full_name",
        u."phone",
        u."role"::text,
        u."staff_title",
        u."is_active" AS user_is_active,
        u."last_login_at",
        u."created_at" AS user_created_at,
        t."business_name" AS tenant_business_name,
        t."slug" AS tenant_slug,
        t."is_active" AS tenant_is_active,
        t."created_at" AS tenant_created_at
    FROM "sessions" s
    INNER JOIN "users" u ON u."id" = s."user_id"
    INNER JOIN "tenants" t ON t."id" = s."tenant_id"
    WHERE s."token_hash" = p_token_hash
      AND s."revoked_at" IS NULL
      AND s."expires_at" > NOW()
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION "app_auth_find_invitation_by_token_hash"(p_token_hash TEXT)
RETURNS TABLE (
    id UUID,
    tenant_id UUID,
    invitee_name VARCHAR,
    invitee_email VARCHAR,
    invitee_phone VARCHAR,
    staff_title VARCHAR,
    role TEXT,
    status TEXT,
    expires_at TIMESTAMPTZ,
    tenant_business_name VARCHAR,
    tenant_slug VARCHAR,
    tenant_is_active BOOLEAN,
    tenant_created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        i."id",
        i."tenant_id",
        i."invitee_name",
        i."invitee_email",
        i."invitee_phone",
        i."staff_title",
        i."role"::text,
        i."status"::text,
        i."expires_at",
        t."business_name" AS tenant_business_name,
        t."slug" AS tenant_slug,
        t."is_active" AS tenant_is_active,
        t."created_at" AS tenant_created_at
    FROM "staff_invitations" i
    INNER JOIN "tenants" t ON t."id" = i."tenant_id"
    WHERE i."token_hash" = p_token_hash
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION "app_auth_register_tenant_owner"(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_auth_find_user_for_login"(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_auth_find_session_by_token_hash"(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_auth_find_invitation_by_token_hash"(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "app_auth_register_tenant_owner"(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO okcredit_runtime;
GRANT EXECUTE ON FUNCTION "app_auth_find_user_for_login"(TEXT) TO okcredit_runtime;
GRANT EXECUTE ON FUNCTION "app_auth_find_session_by_token_hash"(TEXT) TO okcredit_runtime;
GRANT EXECUTE ON FUNCTION "app_auth_find_invitation_by_token_hash"(TEXT) TO okcredit_runtime;
