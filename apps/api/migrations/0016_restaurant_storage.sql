SET LOCAL search_path = pg_catalog;

CREATE TABLE platform.restaurant_tables (
  source_schema name NOT NULL,
  table_name name PRIMARY KEY
);
INSERT INTO platform.restaurant_tables (source_schema, table_name) VALUES
  ('catalogue', 'drafts'),
  ('catalogue', 'dish_media'),
  ('catalogue', 'menu_imports'),
  ('catalogue', 'menu_locales'),
  ('catalogue', 'menu_versions'),
  ('catalogue', 'menu_publication_outbox'),
  ('catalogue', 'current_menu_versions'),
  ('catalogue', 'dish_availability'),
  ('sales', 'imports'),
  ('sales', 'events'),
  ('sales', 'item_mappings'),
  ('reporting', 'activity'),
  ('reporting', 'voice_alerts'),
  ('voice', 'outlet_policy');

ALTER TABLE platform.tenant_schemas
  ADD COLUMN reader_role name GENERATED ALWAYS AS (('tm_reader_' || replace(tenant_id::text, '-', ''))::name) STORED UNIQUE,
  ADD COLUMN storage_ready boolean NOT NULL DEFAULT false;

-- Keep the SQL used by the API, workers and publication functions on the
-- original relation names. Partition routing puts every row in its actual
-- restaurant schema and rejects inserts for an unprovisioned tenant.
CREATE SCHEMA restaurant_storage_upgrade;
CREATE TEMP TABLE restaurant_triggers ON COMMIT DROP AS
SELECT pg_get_triggerdef(t.oid) AS ddl
FROM platform.restaurant_tables r
JOIN pg_trigger t ON t.tgrelid = to_regclass(format('%I.%I', r.source_schema, r.table_name))
WHERE NOT t.tgisinternal;

DO $$
DECLARE
  relation record;
  primary_key name;
  qualified text;
  legacy text;
  foreign_keys text[] := ARRAY[]::text[];
  command text;
BEGIN
  FOR relation IN
    SELECT r.*, to_regclass(format('%I.%I', r.source_schema, r.table_name)) AS relation_id
    FROM platform.restaurant_tables r ORDER BY table_name
  LOOP
    qualified := format('%I.%I', relation.source_schema, relation.table_name);
    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', qualified);
    foreign_keys := foreign_keys || ARRAY(
      SELECT format('ALTER TABLE %s ADD CONSTRAINT %I %s',
        qualified, conname, pg_get_constraintdef(oid))
      FROM pg_constraint WHERE conrelid = relation.relation_id AND contype = 'f'
    );
  END LOOP;

  FOR relation IN SELECT * FROM platform.restaurant_tables ORDER BY table_name
  LOOP
    qualified := format('%I.%I', relation.source_schema, relation.table_name);
    legacy := format('restaurant_storage_upgrade.%I', relation.table_name);
    EXECUTE format('ALTER TABLE %s SET SCHEMA restaurant_storage_upgrade', qualified);
    EXECUTE format('ALTER TABLE %s DISABLE ROW LEVEL SECURITY', legacy);

    -- PostgreSQL requires partition keys in unique indexes. These UUID
    -- primary keys are referenced internally with the tenant or worker-job ID.
    SELECT conname INTO primary_key
    FROM pg_constraint
    WHERE conrelid = legacy::regclass AND contype = 'p'
      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (id)';
    IF FOUND THEN
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', legacy, primary_key);
    END IF;
    EXECUTE format('CREATE TABLE %s (LIKE %s INCLUDING ALL) PARTITION BY LIST (tenant_id)', qualified, legacy);
    IF primary_key IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %s ADD PRIMARY KEY (tenant_id, id)', qualified);
    END IF;
  END LOOP;

  FOREACH command IN ARRAY foreign_keys LOOP
    EXECUTE command;
  END LOOP;

END
$$;

CREATE OR REPLACE FUNCTION platform.provision_tenant_schema(p_tenant_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  storage platform.tenant_schemas%ROWTYPE;
  relation record;
  parent text;
  partition text;
BEGIN
  INSERT INTO platform.tenant_schemas (tenant_id)
  VALUES (p_tenant_id) ON CONFLICT (tenant_id) DO NOTHING
  RETURNING * INTO storage;

  IF FOUND THEN
    EXECUTE format('CREATE SCHEMA %I', storage.schema_name);
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, tastemate_runtime', storage.schema_name);
  ELSE
    SELECT * INTO STRICT storage FROM platform.tenant_schemas
    WHERE tenant_id = p_tenant_id FOR UPDATE;
    IF to_regnamespace(storage.schema_name) IS NULL THEN
      RAISE EXCEPTION 'Registered restaurant schema % is missing', storage.schema_name;
    END IF;
  END IF;

  IF NOT storage.storage_ready THEN
    EXECUTE format(
      'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',
      storage.reader_role
    );
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', storage.schema_name, storage.reader_role);

    FOR relation IN SELECT * FROM platform.restaurant_tables ORDER BY table_name
    LOOP
      parent := format('%I.%I', relation.source_schema, relation.table_name);
      partition := format('%I.%I', storage.schema_name, relation.table_name);
      EXECUTE format('CREATE TABLE %s (LIKE %s INCLUDING ALL)', partition, parent);
      EXECUTE format('ALTER TABLE %s ATTACH PARTITION %s FOR VALUES IN (%L)', parent, partition, p_tenant_id);
      EXECUTE format(
        'REVOKE ALL ON TABLE %s FROM PUBLIC, tastemate_runtime, tastemate_identity_lookup, tastemate_worker',
        partition
      );
      EXECUTE format('GRANT SELECT ON TABLE %s TO %I', partition, storage.reader_role);
    END LOOP;
    UPDATE platform.tenant_schemas SET storage_ready = true WHERE tenant_id = p_tenant_id;
  END IF;

  RETURN storage.schema_name;
END
$$;

SELECT platform.provision_tenant_schema(id) FROM identity.tenants ORDER BY id;

DO $$
DECLARE
  relation record;
  permission record;
  policy record;
  qualified text;
  legacy text;
  roles text;
  command text;
BEGIN
  -- The version tables have self-references and are also referenced by the
  -- outbox and current pointer, so copy version history before those tables.
  FOR relation IN
    SELECT * FROM platform.restaurant_tables
    ORDER BY CASE table_name WHEN 'menu_versions' THEN 0 ELSE 1 END, table_name
  LOOP
    qualified := format('%I.%I', relation.source_schema, relation.table_name);
    legacy := format('restaurant_storage_upgrade.%I', relation.table_name);
    EXECUTE format('INSERT INTO %s SELECT * FROM %s', qualified, legacy);

    FOR permission IN
      SELECT acl.*, NULL::name AS column_name
      FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) acl
      WHERE c.oid = legacy::regclass AND acl.grantee <> c.relowner
      UNION ALL
      SELECT acl.*, a.attname AS column_name
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
      CROSS JOIN LATERAL aclexplode(a.attacl) acl
      WHERE c.oid = legacy::regclass AND acl.grantee <> c.relowner
    LOOP
      EXECUTE format('GRANT %s%s ON TABLE %s TO %s%s',
        permission.privilege_type,
        CASE WHEN permission.column_name IS NULL THEN '' ELSE format(' (%I)', permission.column_name) END,
        qualified,
        CASE WHEN permission.grantee = 0 THEN 'PUBLIC' ELSE format('%I', pg_get_userbyid(permission.grantee)) END,
        CASE WHEN permission.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END);
    END LOOP;

    FOR policy IN
      SELECT * FROM pg_policies
      WHERE schemaname = 'restaurant_storage_upgrade' AND tablename = relation.table_name
    LOOP
      SELECT string_agg(CASE WHEN name = 'public' THEN 'PUBLIC' ELSE format('%I', name) END, ', ')
        INTO roles FROM unnest(policy.roles) AS name;
      EXECUTE format('CREATE POLICY %I ON %s AS %s FOR %s TO %s%s%s',
        policy.policyname, qualified, policy.permissive, policy.cmd, roles,
        coalesce(' USING (' || policy.qual || ')', ''),
        coalesce(' WITH CHECK (' || policy.with_check || ')', ''));
    END LOOP;
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', qualified);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', qualified);
  END LOOP;

  -- Restoring publication triggers after the copy preserves the live pointer
  -- without replaying existing outbox rows.
  FOR command IN SELECT ddl FROM pg_temp.restaurant_triggers LOOP
    EXECUTE command;
  END LOOP;
  SELECT 'DROP TABLE ' || string_agg(format('restaurant_storage_upgrade.%I', table_name), ', ')
    INTO command FROM platform.restaurant_tables;
  EXECUTE command;
END
$$;
DROP SCHEMA restaurant_storage_upgrade;
