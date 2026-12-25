-- The unscoped public endpoint still serves a one-restaurant installation.
-- A shared installation requires a QR or an authenticated manager scope.
CREATE FUNCTION platform.is_single_restaurant()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT count(*) = 1 FROM (SELECT 1 FROM platform.tenant_schemas LIMIT 2) AS tenants
$$;
REVOKE ALL ON FUNCTION platform.is_single_restaurant() FROM PUBLIC;
GRANT USAGE ON SCHEMA platform TO tastemate_identity_lookup;
GRANT EXECUTE ON FUNCTION platform.is_single_restaurant() TO tastemate_identity_lookup;

CREATE FUNCTION catalogue.menu_for_outlet(requested_tenant uuid, requested_outlet uuid)
RETURNS TABLE (version integer, snapshot jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT menu.version, jsonb_set(menu.snapshot, '{media}', coalesce((
    SELECT jsonb_agg(asset.item ORDER BY asset.ordinality)
    FROM jsonb_array_elements(menu.snapshot->'media') WITH ORDINALITY AS asset(item, ordinality)
    JOIN catalogue.dish_media AS active ON active.id::text = asset.item->>'id'
      AND active.tenant_id = menu.tenant_id AND active.outlet_id = menu.outlet_id AND active.approved
  ), '[]'::jsonb))
  FROM catalogue.current_menu_versions AS pointer
  JOIN catalogue.menu_versions AS menu USING (tenant_id, outlet_id, version)
  WHERE pointer.tenant_id = requested_tenant AND pointer.outlet_id = requested_outlet
$$;

CREATE FUNCTION catalogue.availability_for_outlet(
  requested_tenant uuid, requested_outlet uuid, requested_version integer
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT jsonb_build_object(
    'version', menu.version,
    'dishes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'dishId', dish.item->>'id',
        'status', catalogue.dish_service_status(st.stock, st.sold_out_until,
          st.service_from, st.service_to, statement_timestamp())
      ) ORDER BY dish.ordinality)
      FROM jsonb_array_elements(menu.snapshot->'dishes') WITH ORDINALITY AS dish(item, ordinality)
      LEFT JOIN catalogue.dish_availability AS st ON st.tenant_id = menu.tenant_id
        AND st.outlet_id = menu.outlet_id AND st.dish_id = dish.item->>'id'
    ), '[]'::jsonb))
  FROM catalogue.current_menu_versions AS pointer
  JOIN catalogue.menu_versions AS menu USING (tenant_id, outlet_id, version)
  WHERE pointer.tenant_id = requested_tenant AND pointer.outlet_id = requested_outlet
    AND pointer.version = requested_version
$$;
REVOKE ALL ON FUNCTION catalogue.menu_for_outlet(uuid, uuid), catalogue.availability_for_outlet(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalogue.menu_for_outlet(uuid, uuid), catalogue.availability_for_outlet(uuid, uuid, integer)
  TO tastemate_runtime, tastemate_identity_lookup;

GRANT CREATE ON SCHEMA catalogue TO tastemate_identity_lookup;
SET LOCAL ROLE tastemate_identity_lookup;

CREATE OR REPLACE FUNCTION catalogue.current_guest_menu()
RETURNS TABLE (version integer, snapshot jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT menu.version, menu.snapshot
  FROM catalogue.current_menu_versions AS pointer
  CROSS JOIN LATERAL catalogue.menu_for_outlet(pointer.tenant_id, pointer.outlet_id) AS menu
  WHERE platform.is_single_restaurant()
    AND (SELECT count(*) FROM catalogue.current_menu_versions) = 1
$$;

CREATE OR REPLACE FUNCTION catalogue.current_guest_availability(requested_version integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT catalogue.availability_for_outlet(pointer.tenant_id, pointer.outlet_id, requested_version)
  FROM catalogue.current_menu_versions AS pointer
  WHERE platform.is_single_restaurant()
    AND (SELECT count(*) FROM catalogue.current_menu_versions) = 1
$$;

CREATE OR REPLACE FUNCTION catalogue.qr_guest_menu(requested_code text)
RETURNS TABLE (restaurant_name text, version integer, snapshot jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT qr.restaurant_name, menu.version, menu.snapshot
  FROM catalogue.menu_qr AS qr
  LEFT JOIN LATERAL catalogue.menu_for_outlet(qr.tenant_id, qr.outlet_id) AS menu ON true
  WHERE qr.code = requested_code
$$;

CREATE FUNCTION catalogue.qr_guest_availability(requested_code text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT catalogue.availability_for_outlet(qr.tenant_id, qr.outlet_id, pointer.version)
  FROM catalogue.menu_qr AS qr
  JOIN catalogue.current_menu_versions AS pointer USING (tenant_id, outlet_id)
  WHERE qr.code = requested_code
$$;
REVOKE ALL ON FUNCTION catalogue.qr_guest_availability(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalogue.qr_guest_availability(text) TO tastemate_runtime;

CREATE OR REPLACE FUNCTION catalogue.qr_guest_asset(requested_code text, requested_asset uuid)
RETURNS TABLE (tenant_id uuid, outlet_id uuid, kind text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT qr.tenant_id, qr.outlet_id, media.kind
  FROM catalogue.menu_qr AS qr
  JOIN catalogue.current_menu_versions AS pointer USING (tenant_id, outlet_id)
  JOIN catalogue.menu_versions AS version USING (tenant_id, outlet_id, version)
  JOIN catalogue.dish_media AS media ON media.id = requested_asset AND media.approved
    AND media.tenant_id = qr.tenant_id AND media.outlet_id = qr.outlet_id
  WHERE qr.code = requested_code
    AND version.snapshot->'media' @> jsonb_build_array(jsonb_build_object('id', requested_asset::text))
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA catalogue FROM tastemate_identity_lookup;
