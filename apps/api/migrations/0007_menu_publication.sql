CREATE TABLE catalogue.menu_locales (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  draft_revision integer NOT NULL CHECK (draft_revision > 0),
  locale text NOT NULL CHECK (locale IN ('en', 'hi', 'mr')),
  revision integer NOT NULL CHECK (revision > 0),
  approved boolean NOT NULL DEFAULT false,
  names jsonb NOT NULL CHECK (jsonb_typeof(names) = 'array'),
  PRIMARY KEY (tenant_id, outlet_id, draft_revision, locale),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id)
);

CREATE TABLE catalogue.menu_versions (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  draft_revision integer NOT NULL CHECK (draft_revision > 0),
  labelling_required boolean NOT NULL,
  restored_from integer,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id, version),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id, restored_from)
    REFERENCES catalogue.menu_versions(tenant_id, outlet_id, version)
);

CREATE TABLE catalogue.menu_publication_outbox (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id, version),
  FOREIGN KEY (tenant_id, outlet_id, version)
    REFERENCES catalogue.menu_versions(tenant_id, outlet_id, version)
);

CREATE TABLE catalogue.current_menu_versions (
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (tenant_id, outlet_id),
  FOREIGN KEY (tenant_id, outlet_id, version)
    REFERENCES catalogue.menu_versions(tenant_id, outlet_id, version)
);

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['menu_locales', 'menu_versions', 'menu_publication_outbox', 'current_menu_versions']
  LOOP
    EXECUTE format('ALTER TABLE catalogue.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE catalogue.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY publication_scope ON catalogue.%I FOR ALL TO tastemate_runtime
       USING (catalogue.has_scope(tenant_id, outlet_id, true))
       WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true))', relation
    );
  END LOOP;
END
$$;

GRANT SELECT, INSERT ON catalogue.menu_locales, catalogue.menu_versions,
  catalogue.menu_publication_outbox, catalogue.current_menu_versions TO tastemate_runtime;
GRANT UPDATE (revision, approved, names) ON catalogue.menu_locales TO tastemate_runtime;
GRANT UPDATE (version) ON catalogue.current_menu_versions TO tastemate_runtime;

-- Project every committed publication onto a monotonic current-version pointer.
-- The outbox row and pointer update have the same commit boundary.
CREATE FUNCTION catalogue.project_menu_publication() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO catalogue.current_menu_versions AS pointer (tenant_id, outlet_id, version)
  VALUES (NEW.tenant_id, NEW.outlet_id, NEW.version)
  ON CONFLICT (tenant_id, outlet_id) DO UPDATE SET version = EXCLUDED.version
    WHERE pointer.version < EXCLUDED.version;
  RETURN NEW;
END
$$;

CREATE TRIGGER project_menu_publication
AFTER INSERT ON catalogue.menu_publication_outbox
FOR EACH ROW EXECUTE FUNCTION catalogue.project_menu_publication();

GRANT USAGE ON SCHEMA catalogue TO tastemate_identity_lookup;
GRANT SELECT ON catalogue.current_menu_versions, catalogue.menu_versions, catalogue.dish_media TO tastemate_identity_lookup;
CREATE POLICY public_media_lookup ON catalogue.dish_media FOR SELECT TO tastemate_identity_lookup USING (approved);
CREATE POLICY public_pointer_lookup ON catalogue.current_menu_versions FOR SELECT TO tastemate_identity_lookup USING (true);
CREATE POLICY public_version_lookup ON catalogue.menu_versions FOR SELECT TO tastemate_identity_lookup USING (true);

-- Exposes only the current guest projection for a single-restaurant installation.
CREATE FUNCTION catalogue.current_guest_menu()
RETURNS TABLE (version integer, snapshot jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT menu.version, jsonb_set(menu.snapshot, '{media}', COALESCE((
    SELECT jsonb_agg(asset.item ORDER BY asset.ordinality)
    FROM jsonb_array_elements(menu.snapshot->'media') WITH ORDINALITY AS asset(item, ordinality)
    JOIN catalogue.dish_media AS active ON active.id::text = asset.item->>'id'
      AND active.tenant_id = menu.tenant_id AND active.outlet_id = menu.outlet_id AND active.approved
  ), '[]'::jsonb))
  FROM catalogue.current_menu_versions AS pointer
  JOIN catalogue.menu_versions AS menu USING (tenant_id, outlet_id, version)
  WHERE (SELECT count(*) FROM catalogue.current_menu_versions) = 1
$$;
GRANT CREATE ON SCHEMA catalogue TO tastemate_identity_lookup;
ALTER FUNCTION catalogue.current_guest_menu() OWNER TO tastemate_identity_lookup;
REVOKE CREATE ON SCHEMA catalogue FROM tastemate_identity_lookup;
REVOKE ALL ON FUNCTION catalogue.current_guest_menu() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalogue.current_guest_menu() TO tastemate_runtime;
