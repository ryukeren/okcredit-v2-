-- Defense-in-depth PostgreSQL Row-Level Security (RLS) policies for tenant-scoped tables.
-- When executed under a non-table-owner runtime database role with `SET LOCAL app.current_tenant_id = '<tenant_uuid>'`,
-- PostgreSQL restricts row visibility to the authenticated tenant.

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_invitations" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_tenant_isolation" ON "users";
CREATE POLICY "users_tenant_isolation" ON "users"
  USING (
    NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
    OR "tenant_id"::text = current_setting('app.current_tenant_id', true)
  );

DROP POLICY IF EXISTS "sessions_tenant_isolation" ON "sessions";
CREATE POLICY "sessions_tenant_isolation" ON "sessions"
  USING (
    NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
    OR "tenant_id"::text = current_setting('app.current_tenant_id', true)
  );

DROP POLICY IF EXISTS "invitations_tenant_isolation" ON "staff_invitations";
CREATE POLICY "invitations_tenant_isolation" ON "staff_invitations"
  USING (
    NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
    OR "tenant_id"::text = current_setting('app.current_tenant_id', true)
  );
