-- Run once as the dedicated migration database owner on a fresh PostgreSQL 16
-- cluster. Application, worker and billing logins are separate credentials.
DO $$
DECLARE group_role name;
BEGIN
  FOREACH group_role IN ARRAY ARRAY[
    'tastemate_runtime', 'tastemate_identity_lookup',
    'tastemate_worker', 'tastemate_billing_operator'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = group_role) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOBYPASSRLS', group_role);
    END IF;
  END LOOP;
END $$;

-- Migrations need to assign ownership of narrow SECURITY DEFINER functions.
GRANT tastemate_identity_lookup TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
