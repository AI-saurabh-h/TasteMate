-- Managed PostgreSQL has a database owner with CREATEROLE instead of a
-- conventional superuser. The owner already controls these table policies.
CREATE POLICY db_owner_outlet_bootstrap ON identity.tenants
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY db_owner_outlet_bootstrap ON identity.outlets
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY db_owner_outlet_bootstrap ON identity.principals
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY db_owner_outlet_bootstrap ON identity.outlet_grants
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY db_owner_outlet_bootstrap ON identity.outlet_admins
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
