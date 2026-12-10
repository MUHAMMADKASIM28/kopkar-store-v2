-- Provision the least-privileged application runtime role for a fresh database.
-- Run as the schema/deployment owner after Prisma and after-prisma.sql.
-- Set the role password out-of-band (for example with psql \password kopkar_app).

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kopkar_app') THEN
    CREATE ROLE kopkar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END;
$role$;

ALTER ROLE kopkar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

DO $database_grant$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO kopkar_app', current_database());
END;
$database_grant$;
GRANT USAGE ON SCHEMA public, extensions TO kopkar_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kopkar_app;
-- Status history is append-only for the application runtime.
REVOKE UPDATE, DELETE ON public.order_status_log FROM kopkar_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kopkar_app;
GRANT EXECUTE ON FUNCTION extensions.crypt(text, text) TO kopkar_app;
GRANT EXECUTE ON FUNCTION extensions.gen_salt(text, integer) TO kopkar_app;

-- Preserve runtime privileges for future tables created by this same deployer.
DO $defaults$
BEGIN
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kopkar_app',
    current_user
  );
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO kopkar_app',
    current_user
  );
END;
$defaults$;
