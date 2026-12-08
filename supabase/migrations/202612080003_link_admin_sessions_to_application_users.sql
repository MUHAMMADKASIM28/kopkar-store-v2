-- Preserve referential integrity against application-managed admin accounts.
ALTER TABLE public.admin_sessions
  ADD CONSTRAINT admin_sessions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.users(id)
  ON DELETE CASCADE ON UPDATE NO ACTION;
