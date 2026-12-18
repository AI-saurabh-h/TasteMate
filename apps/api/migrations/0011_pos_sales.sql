CREATE SCHEMA sales;
GRANT USAGE ON SCHEMA sales TO tastemate_runtime, tastemate_identity_lookup;

CREATE TABLE sales.imports (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  checksum text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'applied', 'failed')),
  events jsonb,
  row_count int NOT NULL CHECK (row_count BETWEEN 1 AND 5000),
  inserted_count int CHECK (inserted_count BETWEEN 0 AND row_count),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  FOREIGN KEY (id, tenant_id, outlet_id)
    REFERENCES identity.worker_jobs (id, tenant_id, outlet_id) ON DELETE CASCADE,
  CHECK ((state = 'queued') = (events IS NOT NULL)),
  CHECK ((state = 'queued') = (finished_at IS NULL))
);
CREATE UNIQUE INDEX sales_import_dedupe ON sales.imports (tenant_id, outlet_id, checksum)
  WHERE state <> 'failed';
CREATE INDEX sales_import_recent ON sales.imports (tenant_id, outlet_id, created_at DESC);

CREATE TABLE sales.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  event_key text NOT NULL,
  order_key text NOT NULL,
  line_key text NOT NULL,
  pos_item_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('completed', 'refund', 'void')),
  occurred_at timestamptz NOT NULL,
  quantity int NOT NULL CHECK (quantity BETWEEN 0 AND 10000),
  amount_paise bigint NOT NULL CHECK (amount_paise BETWEEN 0 AND 10000000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, event_key),
  CHECK ((status = 'completed' AND quantity > 0) OR
    (status IN ('refund', 'void') AND (quantity > 0 OR amount_paise > 0)))
);
CREATE UNIQUE INDEX sales_one_completion ON sales.events (tenant_id, outlet_id, order_key, line_key)
  WHERE status = 'completed';
CREATE UNIQUE INDEX sales_one_void ON sales.events (tenant_id, outlet_id, order_key, line_key)
  WHERE status = 'void';
CREATE INDEX sales_by_line ON sales.events (tenant_id, outlet_id, order_key, line_key);
CREATE INDEX sales_by_period ON sales.events (tenant_id, outlet_id, occurred_at);

CREATE TABLE sales.item_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  pos_item_id text NOT NULL,
  dish_id text NOT NULL,
  dish_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, pos_item_id)
);

ALTER TABLE sales.imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.imports FORCE ROW LEVEL SECURITY;
ALTER TABLE sales.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.events FORCE ROW LEVEL SECURITY;
ALTER TABLE sales.item_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.item_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY manager_imports ON sales.imports FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));
CREATE POLICY manager_sales ON sales.events FOR SELECT TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true));
CREATE POLICY manager_mappings ON sales.item_mappings FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));
GRANT SELECT, INSERT ON sales.imports TO tastemate_runtime;
GRANT SELECT ON sales.events TO tastemate_runtime;
GRANT SELECT, INSERT, DELETE ON sales.item_mappings TO tastemate_runtime;
GRANT UPDATE (dish_id, dish_name, updated_at) ON sales.item_mappings TO tastemate_runtime;
CREATE POLICY worker_imports ON sales.imports FOR ALL TO tastemate_identity_lookup
  USING (true) WITH CHECK (true);
CREATE POLICY worker_sales ON sales.events FOR ALL TO tastemate_identity_lookup
  USING (true) WITH CHECK (true);
GRANT SELECT ON sales.imports TO tastemate_identity_lookup;
GRANT UPDATE (state, events, inserted_count, error, finished_at) ON sales.imports TO tastemate_identity_lookup;
GRANT SELECT, INSERT ON sales.events TO tastemate_identity_lookup;

CREATE FUNCTION sales.apply_import(requested_job uuid, claimed_tenant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  job sales.imports%ROWTYPE;
  authorized_outlet uuid;
  inserted int;
  failure text;
BEGIN
  SELECT scope.outlet_id INTO authorized_outlet
  FROM identity.authorize_worker_job(requested_job, claimed_tenant) scope;
  IF authorized_outlet IS NULL THEN RETURN; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('pos-sales/' || authorized_outlet, 0));
  IF NOT EXISTS (
    SELECT 1 FROM identity.authorize_worker_job(requested_job, claimed_tenant) scope
    WHERE scope.outlet_id = authorized_outlet
  ) THEN RETURN; END IF;
  SELECT * INTO job FROM sales.imports
  WHERE id = requested_job AND tenant_id = claimed_tenant
    AND outlet_id = authorized_outlet AND state = 'queued' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  BEGIN
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(job.events) AS incoming(
        event_key text, order_key text, line_key text, pos_item_id text, status text,
        occurred_at timestamptz, quantity int, amount_paise bigint
      )
      JOIN sales.events saved ON saved.tenant_id = job.tenant_id
        AND saved.outlet_id = job.outlet_id AND saved.event_key = incoming.event_key
      WHERE (saved.order_key, saved.line_key, saved.pos_item_id, saved.status,
             saved.occurred_at, saved.quantity, saved.amount_paise)
        IS DISTINCT FROM (incoming.order_key, incoming.line_key, incoming.pos_item_id,
             incoming.status, incoming.occurred_at, incoming.quantity, incoming.amount_paise)
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'An event ID already exists with different details.';
    END IF;

    INSERT INTO sales.events (tenant_id, outlet_id, event_key, order_key, line_key,
      pos_item_id, status, occurred_at, quantity, amount_paise)
    SELECT job.tenant_id, job.outlet_id, e.*
    FROM jsonb_to_recordset(job.events) AS e(
      event_key text, order_key text, line_key text, pos_item_id text, status text,
      occurred_at timestamptz, quantity int, amount_paise bigint
    )
    ON CONFLICT (tenant_id, outlet_id, event_key) DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;

    IF EXISTS (
      WITH affected AS (
        SELECT DISTINCT order_key, line_key
        FROM jsonb_to_recordset(job.events) AS e(order_key text, line_key text)
      ), lines AS (
        SELECT e.order_key, e.line_key, count(DISTINCT e.pos_item_id) item_count,
          min(e.occurred_at) FILTER (WHERE e.status = 'completed') completed_at,
          min(e.occurred_at) FILTER (WHERE e.status <> 'completed') first_adjustment_at,
          max(e.occurred_at) FILTER (WHERE e.status = 'refund') last_refund_at,
          max(e.occurred_at) FILTER (WHERE e.status = 'void') void_at,
          max(e.quantity) FILTER (WHERE e.status = 'completed') sold,
          max(e.amount_paise) FILTER (WHERE e.status = 'completed') charged,
          coalesce(sum(e.quantity) FILTER (WHERE e.status <> 'completed'), 0) returned,
          coalesce(sum(e.amount_paise) FILTER (WHERE e.status <> 'completed'), 0) credited
        FROM sales.events e JOIN affected USING (order_key, line_key)
        WHERE e.tenant_id = job.tenant_id AND e.outlet_id = job.outlet_id
        GROUP BY e.order_key, e.line_key
      )
      SELECT 1 FROM lines
      WHERE completed_at IS NULL OR item_count <> 1 OR first_adjustment_at < completed_at
        OR returned > sold OR credited > charged OR last_refund_at > void_at
        OR (void_at IS NOT NULL AND (returned <> sold OR credited <> charged))
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001',
        MESSAGE = 'A refund or void does not reconcile with its completed line. Check the item, timestamp, quantity and remaining amount.';
    END IF;
  EXCEPTION
    WHEN unique_violation THEN
      failure := 'A line has multiple completed or void events. Check the event IDs.';
    WHEN raise_exception THEN
      failure := SQLERRM;
  END;

  UPDATE sales.imports SET state = CASE WHEN failure IS NULL THEN 'applied' ELSE 'failed' END,
    events = NULL, inserted_count = CASE WHEN failure IS NULL THEN inserted END,
    error = failure, finished_at = now()
  WHERE id = job.id AND tenant_id = job.tenant_id AND outlet_id = job.outlet_id;
END
$$;
GRANT CREATE ON SCHEMA sales TO tastemate_identity_lookup;
ALTER FUNCTION sales.apply_import(uuid, uuid) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA sales FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION sales.apply_import(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales.apply_import(uuid, uuid) TO tastemate_worker;
GRANT USAGE ON SCHEMA sales TO tastemate_worker;
