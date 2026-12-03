-- Bind the custom admin session to the unique Supabase Auth session.
-- Enforcement is enabled in a follow-up migration after the application deploys this column.
ALTER TABLE public.admin_sessions
  ADD COLUMN IF NOT EXISTS auth_session_id text;

CREATE INDEX IF NOT EXISTS admin_sessions_auth_session_id_idx
  ON public.admin_sessions (auth_session_id)
  WHERE auth_session_id IS NOT NULL;
