-- The Admin Server Action verifies the standalone JWT and active session before
-- invoking this transaction with service_role. Remove its dependency on auth.uid()/auth.jwt().
DO $$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef(
    'public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)'::regprocedure
  ) INTO v_definition;

  v_definition := regexp_replace(
    v_definition,
    E'\\s*IF NOT public\\.is_admin_user\\(\\) THEN\\s*RAISE EXCEPTION ''Akses admin diperlukan\\.'';\\s*END IF;\\s*',
    E'\n',
    'i'
  );

  IF v_definition LIKE '%is_admin_user()%' THEN
    RAISE EXCEPTION 'Could not remove legacy Supabase Auth check from record_manual_sale_atomic.';
  END IF;

  EXECUTE v_definition;
END;
$$;

REVOKE ALL ON FUNCTION public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)
  TO service_role;
