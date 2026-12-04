-- Customer login rate limiting: 5 failures per member and 20 failures per IP in 15 minutes.

CREATE INDEX IF NOT EXISTS login_attempts_member_failed_recent_idx
  ON public.login_attempts (lower(trim(no_anggota)), attempted_at DESC)
  WHERE success = false;

CREATE INDEX IF NOT EXISTS login_attempts_ip_failed_recent_idx
  ON public.login_attempts (ip_address, attempted_at DESC)
  WHERE success = false AND ip_address IS NOT NULL;

CREATE OR REPLACE FUNCTION public.authenticate_member_with_rate_limit(
  p_no_ang text,
  p_sap text,
  p_nik text,
  p_ip inet DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_no_ang text := lower(trim(coalesce(p_no_ang, '')));
  v_sap text := lower(trim(coalesce(p_sap, '')));
  v_nik text := lower(trim(coalesce(p_nik, '')));
  v_member record;
  v_valid boolean := false;
  v_account_failures integer := 0;
  v_ip_failures integer := 0;
BEGIN
  IF v_no_ang = '' OR (v_sap = '' AND v_nik = '') THEN
    RETURN jsonb_build_object('blocked', false, 'member', NULL);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('member:' || v_no_ang, 0)
  );

  IF p_ip IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('ip:' || p_ip::text, 0)
    );
  END IF;

  SELECT count(*)::integer INTO v_account_failures
    FROM public.login_attempts
   WHERE lower(trim(no_anggota)) = v_no_ang
     AND success = false
     AND attempted_at >= now() - interval '15 minutes';

  IF p_ip IS NOT NULL THEN
    SELECT count(*)::integer INTO v_ip_failures
      FROM public.login_attempts
     WHERE ip_address = p_ip
       AND success = false
       AND attempted_at >= now() - interval '15 minutes';
  END IF;

  IF v_account_failures >= 5 OR v_ip_failures >= 20 THEN
    RETURN jsonb_build_object('blocked', true, 'member', NULL);
  END IF;

  SELECT id, nama, no_anggota INTO v_member
    FROM public.members
   WHERE lower(trim(coalesce(no_anggota, ''))) = v_no_ang
     AND (
       (v_sap <> '' AND lower(trim(coalesce(sap, ''))) = v_sap)
       OR
       (v_nik <> '' AND lower(trim(coalesce(nik, ''))) = v_nik)
     )
   LIMIT 1;

  v_valid := FOUND;

  INSERT INTO public.login_attempts (no_anggota, ip_address, success)
  VALUES (v_no_ang, p_ip, v_valid);

  IF NOT v_valid THEN
    RETURN jsonb_build_object('blocked', false, 'member', NULL);
  END IF;

  RETURN jsonb_build_object(
    'blocked', false,
    'member', jsonb_build_object(
      'id', v_member.id,
      'nama', v_member.nama,
      'no_anggota', v_member.no_anggota
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.authenticate_member_with_rate_limit(text, text, text, inet)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authenticate_member_with_rate_limit(text, text, text, inet)
  TO service_role;
