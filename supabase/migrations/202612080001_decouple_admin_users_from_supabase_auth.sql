-- The application now manages administrator passwords and sessions itself.
-- Remove the legacy FK to Supabase Auth so creating an admin no longer requires
-- an auth.users row and the application can run on plain PostgreSQL.
ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_id_fkey;
