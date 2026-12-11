DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tastemate_worker') THEN
    CREATE ROLE tastemate_worker NOLOGIN NOBYPASSRLS;
  ELSIF EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'tastemate_worker'
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb)
  ) THEN
    RAISE EXCEPTION 'tastemate_worker must be an unprivileged group role';
  END IF;
END
$$;
GRANT USAGE ON SCHEMA identity TO tastemate_worker;

CREATE TABLE identity.worker_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  principal_id uuid NOT NULL REFERENCES identity.principals (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);

ALTER TABLE identity.worker_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.worker_jobs FORCE ROW LEVEL SECURITY;

CREATE POLICY register_worker_job ON identity.worker_jobs FOR INSERT TO tastemate_runtime
  WITH CHECK (
    principal_id = nullif(current_setting('tastemate.principal_id', true), '')::uuid
    AND tenant_id = nullif(current_setting('tastemate.tenant_id', true), '')::uuid
    AND outlet_id = nullif(current_setting('tastemate.outlet_id', true), '')::uuid
    AND (
      identity.is_scoped_manager(tenant_id, outlet_id, principal_id)
      OR EXISTS (
        SELECT FROM identity.tenant_owners AS owners WHERE owners.tenant_id = worker_jobs.tenant_id
      )
    )
  );

GRANT INSERT (id, tenant_id, outlet_id, principal_id) ON identity.worker_jobs TO tastemate_runtime;
GRANT SELECT ON identity.worker_jobs TO tastemate_identity_lookup;
GRANT SELECT ON identity.tenant_owners, identity.outlet_grants TO tastemate_identity_lookup;
CREATE POLICY lookup_worker_job ON identity.worker_jobs FOR SELECT TO tastemate_identity_lookup USING (true);
CREATE POLICY lookup_worker_owner ON identity.tenant_owners FOR SELECT TO tastemate_identity_lookup USING (true);
CREATE POLICY lookup_worker_manager ON identity.outlet_grants FOR SELECT TO tastemate_identity_lookup USING (true);

CREATE FUNCTION identity.authorize_worker_job(requested_job uuid, claimed_tenant uuid)
RETURNS TABLE (tenant_id uuid, outlet_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT job.tenant_id, job.outlet_id
  FROM identity.worker_jobs AS job
  WHERE job.id = requested_job AND job.tenant_id = claimed_tenant
    AND (
      EXISTS (
        SELECT FROM identity.tenant_owners AS owners
        WHERE owners.tenant_id = job.tenant_id AND owners.principal_id = job.principal_id
      )
      OR EXISTS (
        SELECT FROM identity.outlet_grants AS grants
        WHERE grants.tenant_id = job.tenant_id AND grants.outlet_id = job.outlet_id
          AND grants.principal_id = job.principal_id AND grants.role = 'manager'
      )
    )
$$;

GRANT CREATE ON SCHEMA identity TO tastemate_identity_lookup;
ALTER FUNCTION identity.authorize_worker_job(uuid, uuid) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA identity FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION identity.authorize_worker_job(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.authorize_worker_job(uuid, uuid) TO tastemate_worker;
