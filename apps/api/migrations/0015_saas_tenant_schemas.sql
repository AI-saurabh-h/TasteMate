CREATE SCHEMA platform;
REVOKE ALL ON SCHEMA platform FROM PUBLIC, tastemate_runtime;

CREATE TABLE platform.tenant_schemas (
  tenant_id uuid PRIMARY KEY REFERENCES identity.tenants (id),
  schema_name text GENERATED ALWAYS AS ('restaurant_' || replace(tenant_id::text, '-', '')) STORED UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION platform.provision_tenant_schema(p_tenant_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  tenant_schema text;
BEGIN
  INSERT INTO platform.tenant_schemas (tenant_id)
  VALUES (p_tenant_id)
  ON CONFLICT (tenant_id) DO NOTHING
  RETURNING schema_name INTO tenant_schema;

  IF FOUND THEN
    EXECUTE format('CREATE SCHEMA %I', tenant_schema);
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, tastemate_runtime', tenant_schema);
  ELSE
    SELECT schema_name INTO STRICT tenant_schema
    FROM platform.tenant_schemas
    WHERE tenant_id = p_tenant_id;
    IF to_regnamespace(tenant_schema) IS NULL THEN
      RAISE EXCEPTION 'Registered restaurant schema % is missing', tenant_schema;
    END IF;
  END IF;
  RETURN tenant_schema;
END
$$;
REVOKE ALL ON FUNCTION platform.provision_tenant_schema(uuid) FROM PUBLIC, tastemate_runtime;

SELECT platform.provision_tenant_schema(id) FROM identity.tenants;
