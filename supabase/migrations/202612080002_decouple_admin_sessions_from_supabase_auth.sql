-- Admin accounts and sessions are managed by the application, not Supabase Auth.
-- Keep the application-owned users foreign key represented in Prisma and remove
-- the legacy auth.users dependency that rejects sessions for standalone admins.
ALTER TABLE public.admin_sessions
  DROP CONSTRAINT IF EXISTS admin_sessions_user_id_fkey;
