DO $bootstrap_check$
DECLARE
  v_hash text;
  v_admin_count integer;
BEGIN
  SELECT count(*) INTO v_admin_count
  FROM public.users
  WHERE role = 'admin';

  IF v_admin_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one bootstrap admin, found %', v_admin_count;
  END IF;

  SELECT c.password_hash INTO v_hash
  FROM public.users u
  JOIN public.admin_credentials c ON c.user_id = u.id
  WHERE lower(u.email) = 'ci-admin@example.invalid'
    AND u.role = 'admin';

  IF v_hash IS NULL OR extensions.crypt('ci-bootstrap-password-123456', v_hash) <> v_hash THEN
    RAISE EXCEPTION 'Bootstrap admin password hash was not created correctly';
  END IF;
END;
$bootstrap_check$;
