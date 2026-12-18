ALTER TABLE platform.plans ADD COLUMN monthly_token_limit integer NOT NULL DEFAULT 100000
  CHECK (monthly_token_limit BETWEEN 0 AND 1000000000);
GRANT SELECT (monthly_token_limit) ON platform.plans TO tastemate_runtime;
GRANT SELECT (id, monthly_token_limit) ON platform.plans TO tastemate_identity_lookup;
GRANT SELECT (plan_id) ON platform.subscriptions TO tastemate_identity_lookup;

CREATE TABLE billing.ai_token_wallets (
  tenant_id uuid NOT NULL REFERENCES identity.tenants (id),
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  text_tokens bigint NOT NULL DEFAULT 0 CHECK (text_tokens >= 0),
  voice_tokens bigint NOT NULL DEFAULT 0 CHECK (voice_tokens >= 0),
  held_tokens bigint NOT NULL DEFAULT 0 CHECK (held_tokens >= 0),
  estimated_tokens bigint NOT NULL DEFAULT 0 CHECK (estimated_tokens >= 0),
  PRIMARY KEY (tenant_id, month)
);
ALTER TABLE billing.ai_token_wallets ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped_token_wallet ON billing.ai_token_wallets FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, nullif(current_setting('tastemate.outlet_id', true), '')::uuid, true));
CREATE POLICY meter_token_wallet ON billing.ai_token_wallets FOR ALL TO tastemate_identity_lookup
  USING (true) WITH CHECK (true);
GRANT SELECT ON billing.ai_token_wallets TO tastemate_runtime;
GRANT SELECT, INSERT, UPDATE ON billing.ai_token_wallets TO tastemate_identity_lookup;

CREATE TABLE billing.ai_token_attempts (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  month date NOT NULL,
  session_hash text NOT NULL CHECK (session_hash ~ '^[0-9a-f]{64}$'),
  turn_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('text','voice')),
  provider text NOT NULL CHECK (provider IN ('gemini','openai')),
  reserved_tokens integer NOT NULL CHECK (reserved_tokens BETWEEN 1 AND 65536),
  settled_tokens integer CHECK (settled_tokens >= 0),
  estimated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  FOREIGN KEY (tenant_id, month) REFERENCES billing.ai_token_wallets (tenant_id, month),
  CHECK ((settled_tokens IS NULL) = (settled_at IS NULL))
);
GRANT SELECT, INSERT, UPDATE, DELETE ON billing.ai_token_attempts TO tastemate_identity_lookup;

CREATE FUNCTION billing.ai_token_month() RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date
$$;

CREATE FUNCTION billing.ai_token_limit(p_tenant uuid, p_outlet uuid) RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce((
    SELECT p.monthly_token_limit FROM platform.subscriptions s
    JOIN platform.plans p ON p.id = s.plan_id
    WHERE s.tenant_id = p_tenant AND s.outlet_id = p_outlet
  ), 100000)
$$;

CREATE FUNCTION billing.ai_token_balance(p_tenant uuid, p_outlet uuid)
RETURNS TABLE(month date, token_limit integer, text_tokens bigint, voice_tokens bigint,
  held_tokens bigint, estimated_tokens bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT cycle.month, billing.ai_token_limit(p_tenant, p_outlet),
    coalesce(w.text_tokens,0), coalesce(w.voice_tokens,0),
    coalesce(w.held_tokens,0), coalesce(w.estimated_tokens,0)
  FROM (SELECT billing.ai_token_month() AS month) cycle
  LEFT JOIN billing.ai_token_wallets w ON w.tenant_id = p_tenant AND w.month = cycle.month
$$;

GRANT CREATE ON SCHEMA billing TO tastemate_identity_lookup;
SET LOCAL ROLE tastemate_identity_lookup;

CREATE FUNCTION billing.ai_tokens_available(p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT b.text_tokens + b.voice_tokens + b.held_tokens < b.token_limit
  FROM catalogue.menu_qr q
  CROSS JOIN LATERAL billing.ai_token_balance(q.tenant_id, q.outlet_id) b
  WHERE q.code = p_code
$$;

CREATE FUNCTION billing.reserve_ai_tokens(
  p_code text, p_session_hash text, p_turn uuid, p_attempt uuid,
  p_channel text, p_provider text, p_tokens integer
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid;
  outlet uuid;
  cycle date := billing.ai_token_month();
  cap integer;
  access text;
BEGIN
  SELECT q.tenant_id, q.outlet_id INTO tenant, outlet FROM catalogue.menu_qr q WHERE q.code = p_code;
  IF NOT FOUND THEN RETURN 'unavailable'; END IF;
  access := billing.guest_state(p_code);
  IF access = 'suspended' OR (p_channel = 'voice' AND access = 'grace') THEN
    RETURN 'unavailable';
  END IF;
  cap := billing.ai_token_limit(tenant, outlet);

  INSERT INTO billing.ai_token_wallets (tenant_id, month) VALUES (tenant, cycle)
  ON CONFLICT (tenant_id, month) DO NOTHING;
  INSERT INTO billing.ai_token_attempts (id, tenant_id, month, session_hash, turn_id, channel, provider, reserved_tokens)
  VALUES (p_attempt, tenant, cycle, p_session_hash, p_turn, p_channel, p_provider, p_tokens)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;

  UPDATE billing.ai_token_wallets w SET held_tokens = held_tokens + p_tokens
  WHERE w.tenant_id = tenant AND w.month = cycle
    AND w.text_tokens + w.voice_tokens + w.held_tokens + p_tokens <= cap;
  IF NOT FOUND THEN
    DELETE FROM billing.ai_token_attempts WHERE id = p_attempt;
    RETURN 'exhausted';
  END IF;
  RETURN 'reserved';
END
$$;

CREATE FUNCTION billing.settle_ai_tokens(
  p_session_hash text, p_turn uuid, p_attempt uuid, p_reported_tokens integer
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  attempt billing.ai_token_attempts%ROWTYPE;
  charged integer;
BEGIN
  SELECT * INTO attempt FROM billing.ai_token_attempts
  WHERE id = p_attempt AND session_hash = p_session_hash AND turn_id = p_turn FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  charged := coalesce(p_reported_tokens, attempt.reserved_tokens);
  IF charged < 0 THEN RAISE EXCEPTION 'Invalid token count' USING ERRCODE = '22023'; END IF;
  IF attempt.settled_at IS NOT NULL THEN
    RETURN attempt.settled_tokens = charged AND attempt.estimated = (p_reported_tokens IS NULL);
  END IF;

  UPDATE billing.ai_token_wallets w SET
    held_tokens = held_tokens - attempt.reserved_tokens,
    text_tokens = text_tokens + CASE attempt.channel WHEN 'text' THEN charged ELSE 0 END,
    voice_tokens = voice_tokens + CASE attempt.channel WHEN 'voice' THEN charged ELSE 0 END,
    estimated_tokens = estimated_tokens + CASE WHEN p_reported_tokens IS NULL THEN charged ELSE 0 END
  WHERE w.tenant_id = attempt.tenant_id AND w.month = attempt.month;
  UPDATE billing.ai_token_attempts SET settled_tokens = charged, settled_at = statement_timestamp(),
    estimated = p_reported_tokens IS NULL WHERE id = p_attempt;
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION billing.ai_tokens_available(text),
  billing.reserve_ai_tokens(text,text,uuid,uuid,text,text,integer),
  billing.settle_ai_tokens(text,uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing.ai_tokens_available(text),
  billing.reserve_ai_tokens(text,text,uuid,uuid,text,text,integer),
  billing.settle_ai_tokens(text,uuid,uuid,integer) TO tastemate_runtime;

RESET ROLE;
REVOKE CREATE ON SCHEMA billing FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION billing.ai_token_month(), billing.ai_token_limit(uuid, uuid),
  billing.ai_token_balance(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing.ai_token_month(), billing.ai_token_limit(uuid, uuid),
  billing.ai_token_balance(uuid, uuid) TO tastemate_runtime, tastemate_identity_lookup;

CREATE FUNCTION platform.create_plan(p_token_hash text, p_name text, p_monthly_token_limit integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor uuid := platform.require_operator(p_token_hash);
  plan uuid;
BEGIN
  INSERT INTO platform.plans (name, monthly_token_limit)
  VALUES (btrim(p_name), p_monthly_token_limit) RETURNING id INTO plan;
  INSERT INTO platform.audit (operator_id, action, details)
  VALUES (actor, 'plan_created', jsonb_build_object('planName', btrim(p_name), 'monthlyTokenLimit', p_monthly_token_limit));
  RETURN plan;
END
$$;
REVOKE ALL ON FUNCTION platform.create_plan(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.create_plan(text, text, integer) TO tastemate_platform_runtime;

CREATE OR REPLACE FUNCTION platform.create_plan(p_token_hash text, p_name text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT platform.create_plan(p_token_hash, p_name, 100000)
$$;

CREATE OR REPLACE FUNCTION platform.console(p_token_hash text)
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
        'voiceUsedMs', usage.used,
        'tokenUsage', jsonb_build_object(
          'month', tokens.month, 'limit', tokens.token_limit, 'textTokens', tokens.text_tokens,
          'voiceTokens', tokens.voice_tokens, 'reservedTokens', tokens.held_tokens,
          'estimatedTokens', tokens.estimated_tokens
        )
      ) ORDER BY lower(o.name), o.id)
      FROM identity.outlets o
      JOIN platform.tenant_schemas t ON t.tenant_id = o.tenant_id AND t.storage_ready
      LEFT JOIN identity.outlet_admins manager ON manager.outlet_id = o.id
      LEFT JOIN platform.subscriptions s ON s.tenant_id = o.tenant_id AND s.outlet_id = o.id
      LEFT JOIN LATERAL billing.current_access(o.tenant_id, o.id, today) billing ON true
      CROSS JOIN LATERAL billing.ai_token_balance(o.tenant_id, o.id) tokens
      LEFT JOIN LATERAL (
        SELECT coalesce(sum(u.billed_ms), 0) AS used FROM voice.usage u
        WHERE u.tenant_id = o.tenant_id AND u.outlet_id = o.id
          AND u.allowance_month = date_trunc('month', today::timestamp)::date
      ) usage ON true
    ), '[]'::jsonb),
    'plans', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'monthlyTokenLimit', p.monthly_token_limit
      ) ORDER BY lower(p.name))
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
