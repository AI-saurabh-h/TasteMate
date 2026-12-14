CREATE TABLE catalogue.dish_availability (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  dish_id text NOT NULL CHECK (dish_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$'),
  revision integer NOT NULL CHECK (revision > 0),
  stock text NOT NULL CHECK (stock IN ('available', 'today', 'persistent')),
  sold_out_until timestamptz,
  service_from time,
  service_to time,
  updated_by uuid NOT NULL REFERENCES identity.principals(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id, dish_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets(tenant_id, id),
  CHECK ((stock = 'today') = (sold_out_until IS NOT NULL)),
  CHECK ((service_from IS NULL AND service_to IS NULL) OR
         (service_from IS NOT NULL AND service_to IS NOT NULL AND service_from <> service_to))
);

ALTER TABLE catalogue.dish_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue.dish_availability FORCE ROW LEVEL SECURITY;
CREATE POLICY availability_scope ON catalogue.dish_availability FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true)
    AND updated_by = nullif(current_setting('tastemate.principal_id', true), '')::uuid);

GRANT SELECT, INSERT ON catalogue.dish_availability TO tastemate_runtime;
GRANT UPDATE (revision, stock, sold_out_until, service_from, service_to, updated_by, updated_at)
  ON catalogue.dish_availability TO tastemate_runtime;
GRANT SELECT ON catalogue.dish_availability TO tastemate_identity_lookup;
CREATE POLICY guest_availability_lookup ON catalogue.dish_availability FOR SELECT TO tastemate_identity_lookup USING (true);

-- Use restaurant local time, with inclusive opening and exclusive closing.
CREATE FUNCTION catalogue.dish_service_status(
  stock text, until_at timestamptz, starts_at time, ends_at time, checked_at timestamptz
) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog
AS $$
  SELECT CASE
    WHEN stock = 'persistent' OR (stock = 'today' AND until_at > checked_at) THEN 'sold_out'
    WHEN starts_at IS NULL THEN 'available'
    WHEN starts_at < ends_at AND local_time >= starts_at AND local_time < ends_at THEN 'available'
    WHEN starts_at > ends_at AND (local_time >= starts_at OR local_time < ends_at) THEN 'available'
    ELSE 'outside_hours'
  END
  FROM (SELECT (checked_at AT TIME ZONE 'Asia/Kolkata')::time AS local_time) AS clock
$$;

-- Only the live menu's IDs are exposed, with no admin settings or actor details.
CREATE FUNCTION catalogue.current_guest_availability(requested_version integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT jsonb_build_object(
    'version', menu.version,
    'dishes', COALESCE(jsonb_agg(jsonb_build_object(
      'dishId', dish.item->>'id',
      'status', catalogue.dish_service_status(st.stock, st.sold_out_until,
        st.service_from, st.service_to, statement_timestamp())
    ) ORDER BY dish.ordinality), '[]'::jsonb)
  )
  FROM catalogue.current_menu_versions AS pointer
  JOIN catalogue.menu_versions AS menu USING (tenant_id, outlet_id, version)
  CROSS JOIN LATERAL jsonb_array_elements(menu.snapshot->'dishes') WITH ORDINALITY AS dish(item, ordinality)
  LEFT JOIN catalogue.dish_availability AS st ON st.tenant_id = menu.tenant_id
    AND st.outlet_id = menu.outlet_id AND st.dish_id = dish.item->>'id'
  WHERE menu.version = requested_version
    AND (SELECT count(*) FROM catalogue.current_menu_versions) = 1
  GROUP BY menu.version
$$;

GRANT CREATE ON SCHEMA catalogue TO tastemate_identity_lookup;
ALTER FUNCTION catalogue.current_guest_availability(integer) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA catalogue FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION catalogue.current_guest_availability(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalogue.current_guest_availability(integer) TO tastemate_runtime;
