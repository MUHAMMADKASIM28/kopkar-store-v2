# Standalone admin authentication cutover (manual review required)

This migration is intentionally supplied as a SQL draft outside Prisma's deployable
migration workflow. Do not run it until the owner has backed up the database, reviewed
the preflight checks, and approved the authentication cutover.

The application code on this branch creates and verifies admin accounts using
public.users and public.admin_credentials. It no longer uses Supabase Auth. The live
database currently has foreign keys from users.id and admin_sessions.user_id to
auth.users(id); those constraints must be replaced before standalone admin account
creation can work.

See ../standalone-admin-auth.sql for the reviewed SQL draft. No database changes are
performed by this file.
