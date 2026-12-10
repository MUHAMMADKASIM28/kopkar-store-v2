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

  IF has_table_privilege(current_user, 'public.order_status_log', 'UPDATE')
     OR has_table_privilege(current_user, 'public.order_status_log', 'DELETE') THEN
    RAISE EXCEPTION 'Runtime role must not update or delete order status audit history';
  END IF;

  IF NOT has_schema_privilege(current_user, 'extensions', 'USAGE') THEN
    RAISE EXCEPTION 'Runtime role cannot use extensions schema';
  END IF;

  IF has_schema_privilege(current_user, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Runtime role must not create objects in the public schema';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_database
    WHERE datname = current_database()
      AND datdba = (SELECT oid FROM pg_roles WHERE rolname = current_user)
  ) THEN
    RAISE EXCEPTION 'Runtime role must not own the application database';
  END IF;

  IF (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit
        FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Runtime role has excessive database privileges';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_auth_members
    WHERE member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
  ) THEN
    RAISE EXCEPTION 'Runtime role must not inherit or assume another database role';
  END IF;

  v_hash := extensions.crypt('runtime-ci-check', extensions.gen_salt('bf', 4));
  IF extensions.crypt('runtime-ci-check', v_hash) <> v_hash THEN
    RAISE EXCEPTION 'Runtime role cannot verify password hashes';
  END IF;
END;
$runtime$;

-- Exercise the actual order triggers under the application role, not just grants.
BEGIN;
SELECT set_config('app.actor', 'runtime:ci-test', true);
INSERT INTO public.orders (
  order_no, fulfillment_type, payment_method, payment_status,
  fulfillment_status, subtotal, total
) VALUES (
  'RUNTIME-CI-ORDER', 'pickup', 'tunai', 'unpaid', 'pending', 0, 0
);
UPDATE public.orders
SET fulfillment_status = 'processing'
WHERE order_no = 'RUNTIME-CI-ORDER';

DO $trigger$
BEGIN
  IF (SELECT count(*) FROM public.order_status_log
      WHERE order_no = 'RUNTIME-CI-ORDER') <> 3 THEN
    RAISE EXCEPTION 'Runtime role could not execute the order status audit trigger';
  END IF;
END;
$trigger$;
ROLLBACK;

RESET ROLE;
