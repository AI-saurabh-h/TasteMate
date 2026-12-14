ALTER TABLE identity.worker_jobs ADD UNIQUE (id, tenant_id, outlet_id);

CREATE TABLE catalogue.menu_imports (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  checksum text NOT NULL,
  format text NOT NULL CHECK (format IN ('csv', 'pdf', 'photo')),
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','processing','ready','failed','applied','superseded')),
  source bytea CHECK (octet_length(source) <= 5242880),
  result jsonb,
  claim uuid,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (id, tenant_id, outlet_id) REFERENCES identity.worker_jobs(id, tenant_id, outlet_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX menu_import_current ON catalogue.menu_imports(tenant_id, outlet_id)
  WHERE state <> 'superseded';

ALTER TABLE catalogue.menu_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue.menu_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_menu_import ON catalogue.menu_imports FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));
GRANT SELECT, INSERT ON catalogue.menu_imports TO tastemate_runtime;
GRANT UPDATE (state, source, result, claim, lease_until) ON catalogue.menu_imports TO tastemate_runtime;

GRANT USAGE ON SCHEMA catalogue TO tastemate_identity_lookup;
GRANT SELECT ON catalogue.menu_imports TO tastemate_identity_lookup;
GRANT UPDATE (state, source, result, claim, lease_until, attempts)
  ON catalogue.menu_imports TO tastemate_identity_lookup;
CREATE POLICY worker_menu_import ON catalogue.menu_imports FOR ALL TO tastemate_identity_lookup
  USING (true) WITH CHECK (true);

CREATE FUNCTION identity.claim_menu_import(requested_job uuid, claimed_tenant uuid, new_claim uuid)
RETURNS TABLE (format text, source bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM identity.authorize_worker_job(requested_job, claimed_tenant)) THEN
    RETURN;
  END IF;

  UPDATE catalogue.menu_imports AS job
  SET state = 'failed', source = NULL, claim = NULL, lease_until = NULL,
      result = '{"rows":[],"message":"Import stopped after three attempts. Upload the file again."}'::jsonb
  WHERE job.id = requested_job AND job.tenant_id = claimed_tenant
    AND job.state = 'processing' AND job.lease_until <= now() AND job.attempts >= 3;

  RETURN QUERY UPDATE catalogue.menu_imports AS job
  SET state = 'processing', claim = new_claim, lease_until = now() + interval '90 seconds',
      attempts = job.attempts + 1
  WHERE job.id = requested_job AND job.tenant_id = claimed_tenant
    AND (job.state = 'queued' OR (job.state = 'processing' AND job.lease_until <= now()))
    AND job.attempts < 3
  RETURNING job.format, job.source;
END
$$;

CREATE FUNCTION identity.finish_menu_import(requested_job uuid, claimed_tenant uuid, current_claim uuid, outcome jsonb, extraction_failed boolean)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
AS $$
  UPDATE catalogue.menu_imports AS job
  SET state = CASE WHEN extraction_failed THEN 'failed' ELSE 'ready' END,
      result = outcome, source = NULL, claim = NULL, lease_until = NULL
  WHERE job.id = requested_job AND job.tenant_id = claimed_tenant
    AND job.state = 'processing' AND job.claim = current_claim
    AND EXISTS (SELECT FROM identity.authorize_worker_job(requested_job, claimed_tenant))
$$;

GRANT CREATE ON SCHEMA identity TO tastemate_identity_lookup;
ALTER FUNCTION identity.claim_menu_import(uuid, uuid, uuid) OWNER TO tastemate_identity_lookup;
ALTER FUNCTION identity.finish_menu_import(uuid, uuid, uuid, jsonb, boolean) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA identity FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION identity.claim_menu_import(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION identity.finish_menu_import(uuid, uuid, uuid, jsonb, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.claim_menu_import(uuid, uuid, uuid) TO tastemate_worker;
GRANT EXECUTE ON FUNCTION identity.finish_menu_import(uuid, uuid, uuid, jsonb, boolean) TO tastemate_worker;
