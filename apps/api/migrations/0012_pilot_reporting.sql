CREATE SCHEMA reporting;
GRANT USAGE ON SCHEMA reporting TO tastemate_runtime, tastemate_identity_lookup, tastemate_worker;

CREATE TABLE reporting.activity (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  occurrence uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('asked', 'recommended', 'saved', 'helpful', 'unhelpful')),
  dish_id text NOT NULL,
  dish_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id, occurrence, kind, dish_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);
CREATE INDEX reporting_activity_period ON reporting.activity (tenant_id, outlet_id, created_at);
ALTER TABLE reporting.activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE reporting.activity FORCE ROW LEVEL SECURITY;
CREATE POLICY report_activity ON reporting.activity FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true));
CREATE POLICY record_activity ON reporting.activity FOR INSERT TO tastemate_identity_lookup WITH CHECK (true);
GRANT SELECT ON reporting.activity TO tastemate_runtime;
GRANT INSERT ON reporting.activity TO tastemate_identity_lookup;

-- Resolve the outlet and dish names from its current publication. The caller
-- supplies only opaque occurrence IDs, categories and published dish IDs.
CREATE FUNCTION reporting.record_guest_activity(code text, event_id uuid, entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO reporting.activity (tenant_id, outlet_id, occurrence, kind, dish_id, dish_name)
  SELECT qr.tenant_id, qr.outlet_id, $2, e.kind, coalesce(d.item->>'id', ''), coalesce(d.item->>'name', '')
  FROM catalogue.menu_qr qr JOIN catalogue.current_menu_versions p USING (tenant_id, outlet_id)
  JOIN catalogue.menu_versions v ON v.tenant_id=p.tenant_id AND v.outlet_id=p.outlet_id AND v.version=p.version
  CROSS JOIN LATERAL jsonb_to_recordset($3) AS e(kind text, dish_id text)
  LEFT JOIN LATERAL jsonb_array_elements(v.snapshot->'dishes') AS d(item) ON d.item->>'id'=e.dish_id
  WHERE qr.code=$1 AND jsonb_array_length($3) <= 30
    AND ((e.kind IN ('helpful', 'unhelpful') AND e.dish_id IS NULL)
      OR (e.kind IN ('asked', 'recommended', 'saved') AND d.item IS NOT NULL))
  ON CONFLICT DO NOTHING
$$;

CREATE TABLE reporting.voice_alerts (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  allowance_month date NOT NULL,
  percent integer NOT NULL CHECK (percent BETWEEN 80 AND 100),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','simulated','unconfirmed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  attempted_at timestamptz,
  finished_at timestamptz,
  PRIMARY KEY (tenant_id, outlet_id, allowance_month),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);
ALTER TABLE reporting.voice_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE reporting.voice_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY dashboard_alerts ON reporting.voice_alerts FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true));
CREATE POLICY wallet_alerts ON reporting.voice_alerts FOR INSERT TO tastemate_runtime
  WITH CHECK (tenant_id = nullif(current_setting('tastemate.voice_tenant', true), '')::uuid
    AND outlet_id = nullif(current_setting('tastemate.voice_outlet', true), '')::uuid);
CREATE POLICY delivery_alerts ON reporting.voice_alerts FOR ALL TO tastemate_identity_lookup
  USING (true) WITH CHECK (true);
GRANT SELECT, INSERT ON reporting.voice_alerts TO tastemate_runtime;
GRANT SELECT ON reporting.voice_alerts TO tastemate_identity_lookup;
GRANT UPDATE (status, attempted_at, finished_at) ON reporting.voice_alerts TO tastemate_identity_lookup;

CREATE FUNCTION reporting.claim_voice_alert(configured_outlet uuid)
RETURNS TABLE(allowance_month date, percent integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE reporting.voice_alerts a SET status='sending', attempted_at=now()
  WHERE a.outlet_id=configured_outlet AND a.status='pending'
    AND a.allowance_month=date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
  RETURNING a.allowance_month,a.percent
$$;

CREATE FUNCTION reporting.finish_voice_alert(configured_outlet uuid, alert_month date, result text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE reporting.voice_alerts SET status=result, finished_at=now()
  WHERE outlet_id=configured_outlet AND allowance_month=alert_month AND status='sending'
    AND result IN ('sent','simulated','unconfirmed')
$$;

GRANT CREATE ON SCHEMA reporting TO tastemate_identity_lookup;
ALTER FUNCTION reporting.record_guest_activity(text, uuid, jsonb) OWNER TO tastemate_identity_lookup;
ALTER FUNCTION reporting.claim_voice_alert(uuid) OWNER TO tastemate_identity_lookup;
ALTER FUNCTION reporting.finish_voice_alert(uuid, date, text) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA reporting FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION reporting.record_guest_activity(text, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION reporting.claim_voice_alert(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION reporting.finish_voice_alert(uuid, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reporting.record_guest_activity(text, uuid, jsonb) TO tastemate_runtime;
GRANT EXECUTE ON FUNCTION reporting.claim_voice_alert(uuid), reporting.finish_voice_alert(uuid, date, text) TO tastemate_worker;
