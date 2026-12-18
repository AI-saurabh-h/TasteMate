DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tastemate_platform_runtime') THEN
    CREATE ROLE tastemate_platform_runtime NOLOGIN NOBYPASSRLS;
  ELSIF EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'tastemate_platform_runtime'
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolreplication)
  ) THEN
    RAISE EXCEPTION 'tastemate_platform_runtime must be an unprivileged group role';
  END IF;
END
$$;
GRANT USAGE ON SCHEMA platform TO tastemate_platform_runtime, tastemate_runtime;

CREATE TABLE platform.operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  password_hash text NOT NULL CHECK (password_hash ~ '^scrypt:[0-9a-f]{32}:[0-9a-f]{64}$'),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform.operator_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES platform.operators (id),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours',
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON platform.operators, platform.operator_sessions TO tastemate_platform_runtime;
GRANT UPDATE (failed_attempts, locked_until, updated_at) ON platform.operators TO tastemate_platform_runtime;
GRANT INSERT (operator_id, token_hash), UPDATE (revoked_at)
  ON platform.operator_sessions TO tastemate_platform_runtime;

CREATE TABLE platform.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX platform_plan_name ON platform.plans (lower(name));

CREATE TABLE platform.subscriptions (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  plan_id uuid REFERENCES platform.plans (id),
  ai_paused boolean NOT NULL DEFAULT false,
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);
ALTER TABLE platform.subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY manager_subscription ON platform.subscriptions FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true));
CREATE POLICY guest_pause_lookup ON platform.subscriptions FOR SELECT TO tastemate_identity_lookup
  USING (true);
GRANT SELECT (tenant_id, outlet_id, plan_id, ai_paused) ON platform.subscriptions TO tastemate_runtime;
GRANT SELECT (tenant_id, outlet_id, ai_paused) ON platform.subscriptions TO tastemate_identity_lookup;
GRANT SELECT (id, name) ON platform.plans TO tastemate_runtime;

CREATE TABLE platform.audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES platform.operators (id),
  tenant_id uuid,
  outlet_id uuid,
  action text NOT NULL CHECK (action IN ('restaurant_created','plan_created','subscription_changed')),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);
CREATE INDEX platform_audit_recent ON platform.audit (created_at DESC, id DESC);

CREATE FUNCTION platform.require_operator(p_token_hash text)
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE
  actor uuid;
BEGIN
  SELECT o.id INTO actor FROM platform.operator_sessions s
  JOIN platform.operators o ON o.id = s.operator_id
  WHERE s.token_hash = p_token_hash AND s.expires_at > now()
    AND s.revoked_at IS NULL AND o.disabled_at IS NULL;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'Platform sign-in is required' USING ERRCODE = '28000';
  END IF;
  RETURN actor;
END
$$;

-- The migration owner uses this from the CLI and from the authenticated
-- operator function. The platform runtime does not receive schema creation privileges.
CREATE FUNCTION platform.create_restaurant_manager(
  p_username text, p_name text, p_existing_outlet uuid, p_password_hash text
) RETURNS identity.outlets
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  target identity.outlets%ROWTYPE;
  tenant uuid;
  principal uuid := gen_random_uuid();
BEGIN
  IF p_password_hash IS NULL OR p_password_hash !~ '^scrypt:[0-9a-f]{32}:[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'A valid password hash is required' USING ERRCODE = '22023';
  END IF;
  IF p_existing_outlet IS NULL THEN
    IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Enter a restaurant name' USING ERRCODE = '22023';
    END IF;
    INSERT INTO identity.tenants (name) VALUES (btrim(p_name)) RETURNING id INTO tenant;
    INSERT INTO identity.outlets (tenant_id, name)
    VALUES (tenant, btrim(p_name)) RETURNING * INTO target;
  ELSE
    SELECT * INTO target FROM identity.outlets WHERE id = p_existing_outlet;
    IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002'; END IF;
  END IF;

  INSERT INTO identity.principals (id, issuer, subject) VALUES (principal, 'local-password', principal::text);
  INSERT INTO identity.outlet_grants (tenant_id, outlet_id, principal_id, role)
    VALUES (target.tenant_id, target.id, principal, 'manager');
  INSERT INTO identity.outlet_admins (tenant_id, outlet_id, principal_id, username, password_hash)
    VALUES (target.tenant_id, target.id, principal, p_username, p_password_hash);
  PERFORM platform.provision_tenant_schema(target.tenant_id);
  RETURN target;
END
$$;

CREATE FUNCTION platform.onboard(p_token_hash text, p_name text, p_username text, p_password_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor uuid := platform.require_operator(p_token_hash);
  target identity.outlets%ROWTYPE;
BEGIN
  SELECT * INTO target FROM platform.create_restaurant_manager(p_username, p_name, NULL, p_password_hash);
  INSERT INTO platform.audit (operator_id, tenant_id, outlet_id, action, details)
  VALUES (actor, target.tenant_id, target.id, 'restaurant_created', jsonb_build_object('managerLogin', p_username));
  RETURN target.id;
END
$$;

CREATE FUNCTION platform.create_plan(p_token_hash text, p_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor uuid := platform.require_operator(p_token_hash);
  plan uuid;
BEGIN
  INSERT INTO platform.plans (name) VALUES (btrim(p_name)) RETURNING id INTO plan;
  INSERT INTO platform.audit (operator_id, action, details)
  VALUES (actor, 'plan_created', jsonb_build_object('planName', btrim(p_name)));
  RETURN plan;
END
$$;

CREATE FUNCTION platform.set_subscription(
  p_token_hash text, p_outlet uuid, p_plan uuid, p_paused boolean, p_revision integer
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor uuid := platform.require_operator(p_token_hash);
  tenant uuid;
  existing platform.subscriptions%ROWTYPE;
  next_revision integer;
BEGIN
  SELECT tenant_id INTO tenant FROM identity.outlets WHERE id = p_outlet FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002'; END IF;
  IF p_plan IS NOT NULL AND NOT EXISTS (SELECT FROM platform.plans WHERE id = p_plan) THEN
    RAISE EXCEPTION 'Plan not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO existing FROM platform.subscriptions WHERE tenant_id = tenant AND outlet_id = p_outlet;
  IF coalesce(existing.revision, 0) IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'Subscription changed. Refresh and try again.' USING ERRCODE = '40001';
  END IF;
  IF ROW(existing.plan_id, coalesce(existing.ai_paused, false)) IS NOT DISTINCT FROM ROW(p_plan, p_paused) THEN
    RETURN p_revision;
  END IF;

  next_revision := p_revision + 1;
  INSERT INTO platform.subscriptions (tenant_id, outlet_id, plan_id, ai_paused, revision)
  VALUES (tenant, p_outlet, p_plan, p_paused, next_revision)
  ON CONFLICT (tenant_id, outlet_id) DO UPDATE
    SET plan_id = excluded.plan_id, ai_paused = excluded.ai_paused,
        revision = excluded.revision, updated_at = now();
  INSERT INTO platform.audit (operator_id, tenant_id, outlet_id, action, details)
  VALUES (actor, tenant, p_outlet, 'subscription_changed', jsonb_build_object(
    'previousPlan', (SELECT name FROM platform.plans WHERE id = existing.plan_id),
    'planName', (SELECT name FROM platform.plans WHERE id = p_plan),
    'previousAiPaused', coalesce(existing.ai_paused, false),
    'aiPaused', p_paused
  ));
  RETURN next_revision;
END
$$;

-- The console display reads billing state and aggregate voice usage only.
CREATE POLICY platform_owner_billing_summary ON billing.entries FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY platform_owner_voice_summary ON voice.usage FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION platform.console(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor uuid := platform.require_operator(p_token_hash);
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  RETURN jsonb_build_object(
    'username', (SELECT username FROM platform.operators WHERE id = actor),
    'restaurants', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.name, 'managerLogin', manager.username,
        'planId', s.plan_id, 'aiPaused', coalesce(s.ai_paused, false),
        'revision', coalesce(s.revision, 0), 'billingState', billing.state,
        'voiceUsedMs', usage.used
      ) ORDER BY lower(o.name), o.id)
      FROM identity.outlets o
      JOIN platform.tenant_schemas t ON t.tenant_id = o.tenant_id AND t.storage_ready
      LEFT JOIN identity.outlet_admins manager ON manager.outlet_id = o.id
      LEFT JOIN platform.subscriptions s ON s.tenant_id = o.tenant_id AND s.outlet_id = o.id
      LEFT JOIN LATERAL billing.current_access(o.tenant_id, o.id, today) billing ON true
      LEFT JOIN LATERAL (
        SELECT coalesce(sum(u.billed_ms), 0) AS used FROM voice.usage u
        WHERE u.tenant_id = o.tenant_id AND u.outlet_id = o.id
          AND u.allowance_month = date_trunc('month', today::timestamp)::date
      ) usage ON true
    ), '[]'::jsonb),
    'plans', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) ORDER BY lower(p.name))
      FROM platform.plans p
    ), '[]'::jsonb),
    'audit', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'action', a.action, 'details', a.details, 'username', operator.username,
        'restaurantName', o.name, 'createdAt', a.created_at
      ) ORDER BY a.created_at DESC, a.id DESC)
      FROM (SELECT * FROM platform.audit ORDER BY created_at DESC, id DESC LIMIT 30) a
      JOIN platform.operators operator ON operator.id = a.operator_id
      LEFT JOIN identity.outlets o ON o.id = a.outlet_id
    ), '[]'::jsonb)
  );
END
$$;

REVOKE ALL ON FUNCTION platform.require_operator(text),
  platform.create_restaurant_manager(text, text, uuid, text),
  platform.onboard(text, text, text, text), platform.create_plan(text, text),
  platform.set_subscription(text, uuid, uuid, boolean, integer), platform.console(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.require_operator(text), platform.onboard(text, text, text, text), platform.create_plan(text, text),
  platform.set_subscription(text, uuid, uuid, boolean, integer), platform.console(text) TO tastemate_platform_runtime;

GRANT CREATE ON SCHEMA billing TO tastemate_identity_lookup;
SET LOCAL ROLE tastemate_identity_lookup;
CREATE OR REPLACE FUNCTION billing.guest_state(p_code text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN s.ai_paused THEN 'suspended' ELSE a.state END
  FROM catalogue.menu_qr q
  LEFT JOIN platform.subscriptions s ON s.tenant_id = q.tenant_id AND s.outlet_id = q.outlet_id
  LEFT JOIN LATERAL billing.current_access(q.tenant_id, q.outlet_id,
    (now() AT TIME ZONE 'Asia/Kolkata')::date) a ON true
  WHERE q.code = p_code
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA billing FROM tastemate_identity_lookup;
