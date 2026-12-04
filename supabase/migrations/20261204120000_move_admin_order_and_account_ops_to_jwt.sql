-- Admin order mutation now relies on the signed-JWT Server Action boundary and service_role.
DO $$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef(
    'public.admin_update_order(text,text,text)'::regprocedure
  ) INTO v_definition;

  v_definition := regexp_replace(
    v_definition,
    E'\\s*IF NOT public\\.is_admin_user\\(\\) THEN\\s*RAISE EXCEPTION ''Akses admin diperlukan'';\\s*END IF;\\s*',
    E'\n',
    'i'
  );
  IF v_definition LIKE '%is_admin_user()%' THEN
    RAISE EXCEPTION 'Could not remove legacy Supabase Auth check from admin_update_order.';
  END IF;
  EXECUTE v_definition;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_order(text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_order(text,text,text)
  TO service_role;

-- Create new Admin accounts without creating Supabase Auth users.
CREATE OR REPLACE FUNCTION public.create_standalone_admin(
  p_email text,
  p_name text,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := trim(coalesce(p_name, ''));
BEGIN
  IF v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$'
     OR length(v_email) > 254
     OR v_name = '' OR length(v_name) > 120
     OR coalesce(length(p_password), 0) < 12
     OR length(p_password) > 1024 THEN
    RAISE EXCEPTION 'Data admin tidak valid. Password minimal 12 karakter.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Email admin sudah digunakan.';
  END IF;

  v_id := pg_catalog.gen_random_uuid();
  INSERT INTO public.users(id, email, name, role)
  VALUES (v_id, v_email, v_name, 'admin');

  INSERT INTO public.admin_credentials(user_id, password_hash, updated_at)
  VALUES (v_id, extensions.crypt(p_password, extensions.gen_salt('bf', 12)), now());

  RETURN jsonb_build_object('id', v_id, 'email', v_email, 'name', v_name, 'role', 'admin');
END;
$function$;

REVOKE ALL ON FUNCTION public.create_standalone_admin(text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_standalone_admin(text,text,text)
  TO service_role;
