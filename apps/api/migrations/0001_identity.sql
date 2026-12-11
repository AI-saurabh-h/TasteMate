DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tastemate_runtime') THEN
    CREATE ROLE tastemate_runtime NOLOGIN NOBYPASSRLS;
  ELSIF EXISTS (
    SELECT FROM pg_roles
    WHERE rolname = 'tastemate_runtime'
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb)
  ) THEN
    RAISE EXCEPTION 'tastemate_runtime must be an unprivileged group role';
  END IF;
END
$$;

CREATE SCHEMA identity;
REVOKE ALL ON SCHEMA identity FROM PUBLIC;
GRANT USAGE ON SCHEMA identity TO tastemate_runtime;

CREATE TABLE identity.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identity.outlets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES identity.tenants (id),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE identity.principals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuer text NOT NULL,
  subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);

CREATE TABLE identity.tenant_owners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES identity.tenants (id),
  principal_id uuid NOT NULL REFERENCES identity.principals (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, principal_id)
);

CREATE TABLE identity.outlet_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  principal_id uuid NOT NULL REFERENCES identity.principals (id),
  role text NOT NULL CHECK (role IN ('manager', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, principal_id)
);

ALTER TABLE identity.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.outlets FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.principals ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.principals FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.tenant_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.tenant_owners FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.outlet_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.outlet_grants FORCE ROW LEVEL SECURITY;

CREATE POLICY own_tenant_grant ON identity.tenant_owners FOR SELECT TO tastemate_runtime
  USING (
    tenant_id = nullif(current_setting('tastemate.tenant_id', true), '')::uuid
    AND principal_id = nullif(current_setting('tastemate.principal_id', true), '')::uuid
  );

CREATE POLICY own_outlet_grant ON identity.outlet_grants FOR SELECT TO tastemate_runtime
  USING (
    tenant_id = nullif(current_setting('tastemate.tenant_id', true), '')::uuid
    AND principal_id = nullif(current_setting('tastemate.principal_id', true), '')::uuid
    AND outlet_id = nullif(current_setting('tastemate.outlet_id', true), '')::uuid
  );

CREATE POLICY visible_tenant ON identity.tenants FOR SELECT TO tastemate_runtime
  USING (
    id = nullif(current_setting('tastemate.tenant_id', true), '')::uuid
    AND (
      EXISTS (SELECT FROM identity.tenant_owners WHERE tenant_id = tenants.id)
      OR EXISTS (SELECT FROM identity.outlet_grants WHERE tenant_id = tenants.id)
    )
  );

CREATE POLICY visible_outlet ON identity.outlets FOR SELECT TO tastemate_runtime
  USING (
    tenant_id = nullif(current_setting('tastemate.tenant_id', true), '')::uuid
    AND (
      nullif(current_setting('tastemate.outlet_id', true), '') IS NULL
      OR id = nullif(current_setting('tastemate.outlet_id', true), '')::uuid
    )
    AND (
      EXISTS (SELECT FROM identity.tenant_owners WHERE tenant_id = outlets.tenant_id)
      OR EXISTS (
        SELECT FROM identity.outlet_grants
        WHERE tenant_id = outlets.tenant_id AND outlet_id = outlets.id
      )
    )
  );

GRANT SELECT ON identity.tenants, identity.outlets, identity.tenant_owners, identity.outlet_grants
  TO tastemate_runtime;
