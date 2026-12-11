DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tastemate_identity_lookup') THEN
    CREATE ROLE tastemate_identity_lookup NOLOGIN NOBYPASSRLS;
  ELSIF EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'tastemate_identity_lookup'
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb)
  ) THEN
    RAISE EXCEPTION 'tastemate_identity_lookup must be an unprivileged group role';
  END IF;
END
$$;
GRANT USAGE ON SCHEMA identity TO tastemate_identity_lookup;
CREATE FUNCTION identity.is_scoped_manager(tenant uuid, outlet uuid, principal uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT FROM identity.outlet_grants AS grants
    WHERE grants.tenant_id = tenant AND grants.outlet_id = outlet
      AND grants.principal_id = principal AND grants.role = 'manager'
  )
$$;
REVOKE ALL ON FUNCTION identity.is_scoped_manager(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.is_scoped_manager(uuid, uuid, uuid) TO tastemate_runtime;

CREATE TABLE identity.outlet_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL UNIQUE,
  principal_id uuid NOT NULL UNIQUE REFERENCES identity.principals (id),
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  password_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);

CREATE TABLE identity.admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES identity.outlet_admins (id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '8 hours'),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE identity.outlet_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.outlet_admins FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.admin_sessions FORCE ROW LEVEL SECURITY;

CREATE POLICY read_admin ON identity.outlet_admins FOR SELECT TO tastemate_runtime
  USING (
    username = nullif(current_setting('tastemate.login_username', true), '')
    OR id = nullif(current_setting('tastemate.login_admin_id', true), '')::uuid
  );

CREATE POLICY update_login_attempts ON identity.outlet_admins FOR UPDATE TO tastemate_runtime
  USING (username = nullif(current_setting('tastemate.login_username', true), ''))
  WITH CHECK (username = nullif(current_setting('tastemate.login_username', true), ''));

CREATE POLICY create_admin_session ON identity.admin_sessions FOR INSERT TO tastemate_runtime
  WITH CHECK (EXISTS (
    SELECT FROM identity.outlet_admins AS admin
    WHERE admin.id = admin_sessions.admin_id AND admin.disabled_at IS NULL
      AND admin.username = nullif(current_setting('tastemate.login_username', true), '')
  ));

CREATE POLICY read_admin_session ON identity.admin_sessions FOR SELECT TO tastemate_runtime
  USING (token_hash = nullif(current_setting('tastemate.admin_token_hash', true), ''));

CREATE POLICY revoke_admin_session ON identity.admin_sessions FOR UPDATE TO tastemate_runtime
  USING (token_hash = nullif(current_setting('tastemate.admin_token_hash', true), ''))
  WITH CHECK (token_hash = nullif(current_setting('tastemate.admin_token_hash', true), ''));

GRANT SELECT ON identity.outlet_admins, identity.admin_sessions TO tastemate_runtime;
GRANT UPDATE (failed_attempts, locked_until, updated_at) ON identity.outlet_admins TO tastemate_runtime;
GRANT INSERT (admin_id, token_hash), UPDATE (revoked_at, updated_at)
  ON identity.admin_sessions TO tastemate_runtime;
