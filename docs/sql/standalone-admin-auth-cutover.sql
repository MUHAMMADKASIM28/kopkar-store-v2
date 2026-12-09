-- MANUAL CUTOVER DRAFT ONLY. NOT AUTOMATICALLY EXECUTED.
-- Back up the database and verify the preflight query before running.
-- Existing admin rows and credentials are preserved.
BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.admin_sessions s
    LEFT JOIN public.users u ON u.id = s.user_id
    WHERE u.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Cutover aborted: admin_sessions contains users absent from public.users';
  END IF;
END
$$;

ALTER TABLE public.admin_sessions
  DROP CONSTRAINT IF EXISTS admin_sessions_user_id_fkey;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_id_fkey;

ALTER TABLE public.admin_sessions
  ADD CONSTRAINT admin_sessions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

COMMIT;
