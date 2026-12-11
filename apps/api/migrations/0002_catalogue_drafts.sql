CREATE SCHEMA catalogue;
REVOKE ALL ON SCHEMA catalogue FROM PUBLIC;
GRANT USAGE ON SCHEMA catalogue TO tastemate_runtime;

CREATE TABLE catalogue.drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES identity.tenants (id),
  outlet_id uuid,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  approved_revision integer CHECK (
    approved_revision IS NULL OR (outlet_id IS NULL AND approved_revision BETWEEN 1 AND revision)
  ),
  contents jsonb NOT NULL CHECK (jsonb_typeof(contents) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id),
  UNIQUE NULLS NOT DISTINCT (tenant_id, outlet_id)
);

ALTER TABLE catalogue.drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue.drafts FORCE ROW LEVEL SECURITY;

-- This function uses the caller's privileges and the Phase 03 identity policies.
CREATE FUNCTION catalogue.has_scope(target_tenant uuid, target_outlet uuid, writing boolean)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT
    target_tenant = nullif(current_setting('tastemate.tenant_id', true), '')::uuid
    AND (
      target_outlet = nullif(current_setting('tastemate.outlet_id', true), '')::uuid
      OR (
        target_outlet IS NULL
        AND (NOT writing OR nullif(current_setting('tastemate.outlet_id', true), '') IS NULL)
      )
    )
    AND (
      EXISTS (
        SELECT FROM identity.tenant_owners AS own WHERE own.tenant_id = target_tenant
      )
      OR (
        (target_outlet IS NOT NULL OR NOT writing)
        AND EXISTS (
          SELECT FROM identity.outlet_grants AS grant_row
          WHERE grant_row.tenant_id = target_tenant
            AND grant_row.role = 'manager'
            AND (target_outlet IS NULL OR grant_row.outlet_id = target_outlet)
        )
      )
    )
$$;

REVOKE ALL ON FUNCTION catalogue.has_scope(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalogue.has_scope(uuid, uuid, boolean) TO tastemate_runtime;

CREATE POLICY read_draft ON catalogue.drafts FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, false));

CREATE POLICY insert_draft ON catalogue.drafts FOR INSERT TO tastemate_runtime
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));

CREATE POLICY update_draft ON catalogue.drafts FOR UPDATE TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));

GRANT SELECT ON catalogue.drafts TO tastemate_runtime;
GRANT INSERT (tenant_id, outlet_id, contents) ON catalogue.drafts TO tastemate_runtime;
GRANT UPDATE (contents, revision, approved_revision, updated_at)
  ON catalogue.drafts TO tastemate_runtime;
