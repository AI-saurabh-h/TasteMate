CREATE TABLE catalogue.menu_qr (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{16}$'),
  restaurant_name text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);

ALTER TABLE catalogue.menu_qr ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue.menu_qr FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_menu_qr ON catalogue.menu_qr FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));
GRANT SELECT, INSERT ON catalogue.menu_qr TO tastemate_runtime;
GRANT UPDATE (code, restaurant_name, issued_at) ON catalogue.menu_qr TO tastemate_runtime;
GRANT SELECT ON catalogue.menu_qr TO tastemate_identity_lookup;
CREATE POLICY guest_menu_qr ON catalogue.menu_qr FOR SELECT TO tastemate_identity_lookup USING (true);

CREATE FUNCTION catalogue.qr_guest_menu(requested_code text)
RETURNS TABLE (restaurant_name text, version integer, snapshot jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT qr.restaurant_name, menu.version, menu.snapshot
  FROM catalogue.menu_qr AS qr
  LEFT JOIN catalogue.current_menu_versions AS pointer USING (tenant_id, outlet_id)
  LEFT JOIN LATERAL catalogue.current_guest_menu() AS menu ON menu.version = pointer.version
  WHERE qr.code = requested_code
$$;

-- The asset must be approved now and included in this QR's published snapshot.
CREATE FUNCTION catalogue.qr_guest_asset(requested_code text, requested_asset uuid)
RETURNS TABLE (tenant_id uuid, outlet_id uuid, kind text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT qr.tenant_id, qr.outlet_id, media.kind
  FROM catalogue.menu_qr AS qr
  JOIN catalogue.current_menu_versions AS pointer USING (tenant_id, outlet_id)
  JOIN catalogue.menu_versions AS version USING (tenant_id, outlet_id, version)
  JOIN catalogue.dish_media AS media ON media.id = requested_asset AND media.approved
    AND media.tenant_id = qr.tenant_id AND media.outlet_id = qr.outlet_id
  WHERE qr.code = requested_code AND (SELECT count(*) FROM catalogue.current_menu_versions) = 1
    AND version.snapshot->'media' @> jsonb_build_array(jsonb_build_object('id', requested_asset::text))
$$;

GRANT CREATE ON SCHEMA catalogue TO tastemate_identity_lookup;
ALTER FUNCTION catalogue.qr_guest_menu(text) OWNER TO tastemate_identity_lookup;
ALTER FUNCTION catalogue.qr_guest_asset(text, uuid) OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA catalogue FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION catalogue.qr_guest_menu(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION catalogue.qr_guest_asset(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalogue.qr_guest_menu(text), catalogue.qr_guest_asset(text, uuid) TO tastemate_runtime;
