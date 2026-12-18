CREATE SCHEMA voice;
GRANT USAGE ON SCHEMA voice TO tastemate_runtime, tastemate_identity_lookup;

CREATE TABLE voice.outlet_policy (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  paused boolean NOT NULL,
  opens_minute integer CHECK (opens_minute BETWEEN 0 AND 1439),
  closes_minute integer CHECK (closes_minute BETWEEN 0 AND 1439),
  hourly_starts integer NOT NULL CHECK (hourly_starts > 0),
  updated_by uuid NOT NULL REFERENCES identity.principals(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((opens_minute IS NULL AND closes_minute IS NULL) OR
         (opens_minute IS NOT NULL AND closes_minute IS NOT NULL AND opens_minute <> closes_minute)),
  PRIMARY KEY (tenant_id, outlet_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets(tenant_id, id)
);
ALTER TABLE voice.outlet_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice.outlet_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY voice_admin ON voice.outlet_policy FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true)
    AND updated_by = nullif(current_setting('tastemate.principal_id', true), '')::uuid);
CREATE POLICY voice_policy_lookup ON voice.outlet_policy FOR SELECT TO tastemate_identity_lookup USING (true);
GRANT SELECT ON voice.outlet_policy TO tastemate_identity_lookup;
GRANT SELECT, INSERT ON voice.outlet_policy TO tastemate_runtime;
GRANT UPDATE (revision, paused, opens_minute, closes_minute, hourly_starts, updated_by, updated_at)
  ON voice.outlet_policy TO tastemate_runtime;

CREATE TABLE voice.platform_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  paused boolean NOT NULL DEFAULT false
);
INSERT INTO voice.platform_policy DEFAULT VALUES;
GRANT SELECT ON voice.platform_policy TO tastemate_runtime, tastemate_identity_lookup;
GRANT UPDATE (revision, paused) ON voice.platform_policy TO tastemate_runtime;

CREATE TABLE voice.usage (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  allowance_month date NOT NULL,
  reserved_ms integer NOT NULL CHECK (reserved_ms > 0),
  billed_ms integer CHECK (billed_ms >= 0),
  event_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  PRIMARY KEY (tenant_id, outlet_id, lease_id),
  UNIQUE (tenant_id, outlet_id, event_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets(tenant_id, id),
  CHECK ((billed_ms IS NULL AND event_id IS NULL AND settled_at IS NULL) OR
         (billed_ms IS NOT NULL AND event_id IS NOT NULL AND settled_at IS NOT NULL))
);
CREATE INDEX voice_usage_month ON voice.usage(tenant_id, outlet_id, allowance_month);
ALTER TABLE voice.usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice.usage FORCE ROW LEVEL SECURITY;
CREATE POLICY voice_usage_scope ON voice.usage FOR ALL TO tastemate_runtime
  USING (tenant_id = nullif(current_setting('tastemate.voice_tenant', true), '')::uuid
    AND outlet_id = nullif(current_setting('tastemate.voice_outlet', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('tastemate.voice_tenant', true), '')::uuid
    AND outlet_id = nullif(current_setting('tastemate.voice_outlet', true), '')::uuid);
GRANT SELECT, INSERT ON voice.usage TO tastemate_runtime;
GRANT UPDATE (connection_id, billed_ms, event_id, settled_at) ON voice.usage TO tastemate_runtime;

-- An active published QR is the only guest lookup key. No identities or usage are exposed.
CREATE FUNCTION voice.policy_for_qr(requested_code text)
RETURNS TABLE(tenant_id uuid, outlet_id uuid, revision integer, paused boolean,
  opens_minute integer, closes_minute integer, hourly_starts integer,
  platform_revision integer, platform_paused boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT qr.tenant_id, qr.outlet_id, coalesce(p.revision, 0), coalesce(p.paused, true),
    p.opens_minute, p.closes_minute, p.hourly_starts, platform.revision, platform.paused
  FROM catalogue.menu_qr qr
  JOIN catalogue.current_menu_versions pointer USING (tenant_id, outlet_id)
  LEFT JOIN voice.outlet_policy p USING (tenant_id, outlet_id)
  CROSS JOIN voice.platform_policy platform
  WHERE qr.code = requested_code
$$;
GRANT CREATE ON SCHEMA voice TO tastemate_identity_lookup;
ALTER FUNCTION voice.policy_for_qr(text) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA voice FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION voice.policy_for_qr(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voice.policy_for_qr(text) TO tastemate_runtime;
