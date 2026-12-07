# Standalone admin authentication cutover (manual review required)

This is a manual SQL cutover draft. Do not run it until the database is backed up,
the preflight query has been reviewed, and the owner has approved the cutover.

The application code on this branch creates and verifies admin accounts using
public.users and public.admin_credentials. It no longer uses Supabase Auth. The live
database currently has foreign keys from users.id and admin_sessions.user_id to
auth.users(id); those constraints must be replaced before standalone admin account
creation can work.

The SQL draft is in prisma/migrations/standalone-admin-auth.sql. No database changes
are performed by this documentation or by the code commits.
