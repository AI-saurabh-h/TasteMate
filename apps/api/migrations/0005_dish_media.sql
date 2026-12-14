CREATE TABLE catalogue.dish_media (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  dish_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('photo', 'video')),
  alt_text text NOT NULL CHECK (char_length(alt_text) BETWEEN 1 AND 160),
  approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES identity.outlets (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, dish_id, kind)
);

ALTER TABLE catalogue.dish_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue.dish_media FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_dish_media ON catalogue.dish_media FOR ALL TO tastemate_runtime
  USING (catalogue.has_scope(tenant_id, outlet_id, true))
  WITH CHECK (catalogue.has_scope(tenant_id, outlet_id, true));
GRANT SELECT, INSERT, UPDATE, DELETE ON catalogue.dish_media TO tastemate_runtime;
