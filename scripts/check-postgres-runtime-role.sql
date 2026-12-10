-- Verify the app runtime role can access application tables and pgcrypto
-- without inheriting superuser or schema-owner privileges.
SET ROLE kopkar_app;

DO $runtime$
DECLARE
  v_hash text;
BEGIN
  IF NOT has_table_privilege(current_user, 'public.members', 'SELECT')
     OR NOT has_table_privilege(current_user, 'public.orders', 'INSERT')
     OR NOT has_table_privilege(current_user, 'public.products', 'UPDATE')
     OR NOT has_table_privilege(current_user, 'public.order_status_log', 'INSERT') THEN
    RAISE EXCEPTION 'Runtime role is missing required application table privileges';
  END IF;

  IF NOT has_schema_privilege(current_user, 'extensions', 'USAGE') THEN
    RAISE EXCEPTION 'Runtime role cannot use extensions schema';
  END IF;

  IF (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit
        FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Runtime role has excessive database privileges';
  END IF;

  v_hash := extensions.crypt('runtime-ci-check', extensions.gen_salt('bf', 4));
  IF extensions.crypt('runtime-ci-check', v_hash) <> v_hash THEN
    RAISE EXCEPTION 'Runtime role cannot verify password hashes';
  END IF;
END;
$runtime$;

RESET ROLE;
