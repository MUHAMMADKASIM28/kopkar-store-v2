-- Only the Supabase Auth session that created the current admin app session
-- may use admin RLS policies or admin SECURITY DEFINER RPCs.
CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.users AS u
    JOIN public.admin_sessions AS s
      ON s.user_id = u.id
    WHERE u.id = (SELECT auth.uid())
      AND u.role = 'admin'
      AND s.auth_session_id = (SELECT auth.jwt() ->> 'session_id')
      AND s.expires_at > now()
      AND s.last_activity > now() - interval '15 minutes'
  );
$function$;

REVOKE ALL ON FUNCTION public.is_admin_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_user() TO authenticated, service_role;
