DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='tastemate_billing_operator') THEN
    CREATE ROLE tastemate_billing_operator NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

CREATE SCHEMA billing;
GRANT USAGE ON SCHEMA billing TO tastemate_runtime, tastemate_identity_lookup, tastemate_billing_operator;

CREATE TABLE billing.entries (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  period date NOT NULL CHECK (extract(day FROM period)=1),
  kind text NOT NULL CHECK (kind IN ('trial','activate','topup','suspend')),
  details jsonb NOT NULL,
  recorded_by name NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES identity.outlets(tenant_id,id)
);
CREATE INDEX billing_outlet_period ON billing.entries(tenant_id,outlet_id,period);
CREATE UNIQUE INDEX billing_one_term ON billing.entries(tenant_id,outlet_id,period,kind)
  WHERE kind <> 'topup';
CREATE UNIQUE INDEX billing_unique_invoice ON billing.entries(tenant_id,outlet_id,(details->>'invoice'))
  WHERE kind IN ('activate','topup');
ALTER TABLE billing.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.entries FORCE ROW LEVEL SECURITY;
CREATE POLICY read_own_ledger ON billing.entries FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id,outlet_id,true));
CREATE POLICY billing_authority ON billing.entries FOR ALL TO tastemate_identity_lookup
  USING (true) WITH CHECK (true);
GRANT SELECT ON billing.entries TO tastemate_runtime, tastemate_identity_lookup;
GRANT INSERT ON billing.entries TO tastemate_identity_lookup;

CREATE FUNCTION billing.balance_for_period(p_tenant uuid,p_outlet uuid,p_period date)
RETURNS integer LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT (coalesce(sum((e.details->>'minutes')::int) FILTER (WHERE e.kind='topup'),0)
    + coalesce(max((e.details->>'minutes')::int) FILTER (WHERE e.kind='activate'),
               max((e.details->>'minutes')::int) FILTER (WHERE e.kind='trial'),0))::integer
  FROM billing.entries e WHERE e.tenant_id=p_tenant AND e.outlet_id=p_outlet AND e.period=p_period
$$;

CREATE FUNCTION billing.current_access(p_tenant uuid,p_outlet uuid,p_day date)
RETURNS TABLE(state text, period date, ends_on date, grace_until date)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH term AS (
    SELECT e.* FROM billing.entries e
    WHERE e.tenant_id=p_tenant AND e.outlet_id=p_outlet AND
      e.kind IN ('trial','activate') AND e.period<=p_day
    ORDER BY e.period DESC, (e.kind='activate') DESC LIMIT 1
  ), dates AS (
    SELECT term.*, CASE WHEN kind='trial' THEN (details->>'endsOn')::date
      ELSE (term.period + interval '1 month')::date END AS expires
    FROM term
  )
  SELECT CASE WHEN EXISTS (
      SELECT 1 FROM billing.entries s WHERE s.tenant_id=p_tenant AND s.outlet_id=p_outlet
        AND s.period=d.period AND s.kind='suspend'
    ) THEN 'suspended'
    WHEN p_day<d.expires THEN CASE d.kind WHEN 'trial' THEN 'trial' ELSE 'active' END
    WHEN d.kind='activate' AND p_day<d.expires+(d.details->>'graceDays')::integer THEN 'grace'
    ELSE 'suspended' END,
    d.period,d.expires,
    d.expires+coalesce((d.details->>'graceDays')::integer,0)
  FROM dates d
$$;

CREATE FUNCTION billing.guest_state(p_code text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.state FROM catalogue.menu_qr q
    CROSS JOIN LATERAL billing.current_access(q.tenant_id,q.outlet_id,
      (now() AT TIME ZONE 'Asia/Kolkata')::date) a
  WHERE q.code=p_code
$$;

CREATE FUNCTION billing.voice_limit(p_period date)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT CASE WHEN count(*)=0 THEN NULL ELSE billing.balance_for_period(
    nullif(current_setting('tastemate.voice_tenant',true),'')::uuid,
    nullif(current_setting('tastemate.voice_outlet',true),'')::uuid,p_period) END
  FROM billing.entries WHERE tenant_id=nullif(current_setting('tastemate.voice_tenant',true),'')::uuid
    AND outlet_id=nullif(current_setting('tastemate.voice_outlet',true),'')::uuid AND period=p_period
$$;

CREATE FUNCTION billing.record(p_id uuid,p_tenant uuid,p_outlet uuid,p_period date,p_kind text,p_details jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  prior billing.entries%ROWTYPE;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  current_month date := date_trunc('month',today::timestamp)::date;
  next_month date := (current_month + interval '1 month')::date;
  state text;
  minutes integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('voice/' || p_outlet::text,0));
  SELECT * INTO prior FROM billing.entries WHERE id=p_id;
  IF FOUND THEN
    IF ROW(prior.tenant_id,prior.outlet_id,prior.period,prior.kind,prior.details)
      IS DISTINCT FROM ROW(p_tenant,p_outlet,p_period,p_kind,p_details) THEN
      RAISE EXCEPTION 'Billing request ID already used' USING ERRCODE='22023';
    END IF;
    RETURN false;
  END IF;
  IF p_period IS NULL OR extract(day FROM p_period)<>1 OR jsonb_typeof(p_details) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Supply a calendar month start and billing details' USING ERRCODE='22023';
  END IF;
  IF p_kind IN ('trial','activate','topup') THEN
    IF jsonb_typeof(p_details->'minutes') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Supply whole voice minutes' USING ERRCODE='22023';
    END IF;
    minutes := (p_details->>'minutes')::integer;
    IF minutes NOT BETWEEN 0 AND 100000 THEN
      RAISE EXCEPTION 'Voice minutes are outside the pilot limits' USING ERRCODE='22023';
    END IF;
  END IF;
  IF p_kind IN ('activate','topup') AND (
      coalesce(p_details->>'invoice','') !~ '^[A-Za-z0-9][A-Za-z0-9/-]{0,15}$'
      OR coalesce(p_details->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$'
      OR jsonb_typeof(p_details->'invoicePaise') IS DISTINCT FROM 'number'
      OR jsonb_typeof(p_details->'paidPaise') IS DISTINCT FROM 'number'
      OR (p_details->>'invoicePaise')::integer NOT BETWEEN 1 AND 100000000
      OR (p_details->>'paidPaise')::integer NOT BETWEEN 0 AND (p_details->>'invoicePaise')::integer
      OR NOT (p_details->>'currency' IS NOT DISTINCT FROM 'INR')
    ) THEN
    RAISE EXCEPTION 'Supply a valid INR invoice reference, GSTIN, and amounts' USING ERRCODE='22023';
  END IF;
  IF p_kind='trial' THEN
    IF (p_details - ARRAY['minutes','endsOn']) <> '{}'::jsonb OR p_period<>current_month
      OR (p_details->>'endsOn')::date IS NULL OR (p_details->>'endsOn')::date<=today
      OR (p_details->>'endsOn')::date>next_month OR EXISTS (
        SELECT 1 FROM billing.entries WHERE tenant_id=p_tenant AND outlet_id=p_outlet
      ) THEN RAISE EXCEPTION 'Trial requires an unused outlet and an end within this cycle' USING ERRCODE='22023'; END IF;
  ELSIF p_kind='activate' THEN
    IF (p_details - ARRAY['minutes','invoice','gstin','invoicePaise','paidPaise','currency','contract','labelling','labellingEvidence','planPaise','graceDays']) <> '{}'::jsonb
      OR p_period NOT IN (current_month,next_month)
      OR coalesce(p_details->>'contract','') !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$'
      OR coalesce(p_details->>'labellingEvidence','') !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$'
      OR coalesce(p_details->>'labelling','') NOT IN ('required_approved','exempt_approved')
      OR jsonb_typeof(p_details->'planPaise') IS DISTINCT FROM 'number'
      OR (p_details->>'planPaise')::integer NOT BETWEEN 1 AND 100000000
      OR jsonb_typeof(p_details->'graceDays') IS DISTINCT FROM 'number'
      OR (p_details->>'graceDays')::integer NOT BETWEEN 0 AND 14
      OR (p_details->>'paidPaise')::integer <> (p_details->>'invoicePaise')::integer
      OR EXISTS (SELECT 1 FROM billing.entries WHERE tenant_id=p_tenant AND outlet_id=p_outlet
        AND period=p_period AND kind='suspend')
      OR (p_details->>'labelling'='required_approved' AND NOT EXISTS (
        SELECT 1 FROM catalogue.current_menu_versions p
          JOIN catalogue.menu_versions v USING (tenant_id,outlet_id,version)
        WHERE p.tenant_id=p_tenant AND p.outlet_id=p_outlet AND v.labelling_required))
      THEN RAISE EXCEPTION 'Activation requires settled invoice, approved terms and labelling evidence' USING ERRCODE='22023'; END IF;
  ELSIF p_kind='topup' THEN
    SELECT x.state INTO state FROM billing.current_access(p_tenant,p_outlet,today) x;
    IF (p_details - ARRAY['minutes','invoice','gstin','invoicePaise','paidPaise','currency']) <> '{}'::jsonb
      OR p_period<>current_month OR state IS DISTINCT FROM 'active' OR minutes<1
      OR billing.balance_for_period(p_tenant,p_outlet,p_period)+minutes>100000
      OR (p_details->>'paidPaise')::integer <> (p_details->>'invoicePaise')::integer
      THEN RAISE EXCEPTION 'Top-ups require a settled invoice and an active current cycle' USING ERRCODE='22023'; END IF;
  ELSIF p_kind='suspend' THEN
    IF p_details <> '{}'::jsonb OR NOT EXISTS (SELECT 1 FROM billing.current_access(p_tenant,p_outlet,today) a WHERE a.period=p_period)
      THEN RAISE EXCEPTION 'Suspension requires the effective billing cycle' USING ERRCODE='22023'; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown billing operation' USING ERRCODE='22023';
  END IF;
  INSERT INTO billing.entries(id,tenant_id,outlet_id,period,kind,details,recorded_by)
    VALUES (p_id,p_tenant,p_outlet,p_period,p_kind,p_details,session_user);
  RETURN true;
END $$;

GRANT CREATE ON SCHEMA billing TO tastemate_identity_lookup;
ALTER FUNCTION billing.guest_state(text) OWNER TO tastemate_identity_lookup;
ALTER FUNCTION billing.voice_limit(date) OWNER TO tastemate_identity_lookup;
ALTER FUNCTION billing.record(uuid,uuid,uuid,date,text,jsonb) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA billing FROM tastemate_identity_lookup;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA billing FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing.current_access(uuid,uuid,date),billing.balance_for_period(uuid,uuid,date)
  TO tastemate_runtime,tastemate_identity_lookup;
GRANT EXECUTE ON FUNCTION billing.guest_state(text),billing.voice_limit(date) TO tastemate_runtime;
GRANT EXECUTE ON FUNCTION billing.record(uuid,uuid,uuid,date,text,jsonb) TO tastemate_billing_operator;
