# Standalone admin authentication cutover

Status: the standalone admin-auth cutover is already reflected in the inspected live
Supabase PostgreSQL database (read-only inspection on 2026-12-09).

The live catalog confirms:
- `public.users.id` has no foreign key to `auth.users(id)`.
- `public.admin_sessions.user_id` references `public.users(id)`.
- `public.admin_credentials.user_id` references `public.users(id)`.

The SQL file at `docs/sql/standalone-admin-auth-cutover.sql` is a historical manual
cutover draft. It is not an outstanding migration and must not be executed again.
No database changes were made during this audit.
