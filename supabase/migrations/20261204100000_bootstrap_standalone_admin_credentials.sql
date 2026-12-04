-- Bootstrap standalone Admin credentials from the existing Supabase Auth bcrypt hashes.
-- The password hashes are copied into a server-only table; plaintext passwords are never read or stored.
DO $$
DECLARE
  v_admin_count integer;
  v_hash_count integer;
BEGIN
  SELECT count(*) INTO v_admin_count FROM public.users WHERE role = 'admin';
  SELECT count(*) INTO v_hash_count
    FROM public.users u
    JOIN auth.users au ON au.id = u.id
   WHERE u.role = 'admin'
     AND au.encrypted_password LIKE '$2%';
  IF v_admin_count <> 2 OR v_hash_count <> v_admin_count THEN
    RAISE EXCEPTION 'Admin credential bootstrap precondition failed: expected two linked bcrypt credentials.';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.admin_credentials (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.admin_credentials TO service_role;

INSERT INTO public.admin_credentials(user_id, password_hash, updated_at)
SELECT u.id, au.encrypted_password, now()
  FROM public.users u
  JOIN auth.users au ON au.id = u.id
 WHERE u.role = 'admin'
   AND au.encrypted_password LIKE '$2%'
ON CONFLICT (user_id) DO UPDATE
  SET password_hash = EXCLUDED.password_hash,
      updated_at = now();

CREATE TABLE IF NOT EXISTS public.admin_login_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL,
  ip_address inet,
  success boolean NOT NULL DEFAULT false,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_login_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.admin_login_attempts TO service_role;
CREATE INDEX IF NOT EXISTS admin_login_attempts_email_recent_idx
  ON public.admin_login_attempts (lower(email), attempted_at DESC)
  WHERE success = false;
CREATE INDEX IF NOT EXISTS admin_login_attempts_ip_recent_idx
  ON public.admin_login_attempts (ip_address, attempted_at DESC)
  WHERE success = false AND ip_address IS NOT NULL;

CREATE OR REPLACE FUNCTION public.authenticate_admin_with_rate_limit(
  p_email text,
  p_password text,
  p_ip inet DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_hash text;
  v_user record;
  v_email_failures integer := 0;
  v_ip_failures integer := 0;
  v_valid boolean := false;
BEGIN
  IF v_email = '' OR length(v_email) > 254 OR coalesce(p_password, '') = '' OR length(p_password) > 1024 THEN
    RETURN jsonb_build_object('blocked', false, 'user', NULL);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('admin-email:' || v_email, 0)
  );
  IF p_ip IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('admin-ip:' || p_ip::text, 0)
    );
  END IF;

  SELECT count(*)::integer INTO v_email_failures
    FROM public.admin_login_attempts
   WHERE lower(email) = v_email
     AND success = false
     AND attempted_at >= now() - interval '15 minutes';

  IF p_ip IS NOT NULL THEN
    SELECT count(*)::integer INTO v_ip_failures
      FROM public.admin_login_attempts
     WHERE ip_address = p_ip
       AND success = false
       AND attempted_at >= now() - interval '15 minutes';
  END IF;

  IF v_email_failures >= 5 OR v_ip_failures >= 20 THEN
    RETURN jsonb_build_object('blocked', true, 'user', NULL);
  END IF;

  SELECT u.id, u.email, u.name, u.role, c.password_hash
    INTO v_user
    FROM public.users u
    JOIN public.admin_credentials c ON c.user_id = u.id
   WHERE lower(u.email) = v_email
     AND u.role = 'admin'
   LIMIT 1;

  IF FOUND THEN
    v_valid := extensions.crypt(p_password, v_user.password_hash) = v_user.password_hash;
  END IF;

  INSERT INTO public.admin_login_attempts(email, ip_address, success)
  VALUES (v_email, p_ip, v_valid);

  IF NOT v_valid THEN
    RETURN jsonb_build_object('blocked', false, 'user', NULL);
  END IF;

  RETURN jsonb_build_object(
    'blocked', false,
    'user', jsonb_build_object(
      'id', v_user.id,
      'email', v_user.email,
      'name', v_user.name,
      'role', v_user.role
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.authenticate_admin_with_rate_limit(text,text,inet)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authenticate_admin_with_rate_limit(text,text,inet)
  TO service_role;
