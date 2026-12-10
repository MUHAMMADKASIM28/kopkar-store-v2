# Prisma schema and database foundation

Prisma is the application's PostgreSQL data-access layer. The database provider is
currently Supabase PostgreSQL for convenience; it can later be replaced by a
self-hosted PostgreSQL 17 instance by changing the server-side `DATABASE_URL`.

## Current architecture

- Application Server Actions and repositories use Prisma for PostgreSQL access.
- Admin and customer authentication use application-managed JWT sessions.
- The application does not require Supabase Auth, Supabase JS/SSR clients, or Supabase
  Realtime at runtime.
- File operations use an S3-compatible adapter. Supabase Storage is the temporary
  S3-compatible provider; a future VPS/R2/MinIO/AWS provider can replace it through
  environment configuration.
- Supabase may continue hosting PostgreSQL and Storage while the project is being
  developed and tested.

## Schema scope and limitations

This Prisma schema is a model of the application tables and relations. It does not
fully express every PostgreSQL feature. Preserve and review separately:

- CHECK constraints and exclusion constraints.
- SQL functions and triggers.
- RLS policies, grants, and role configuration.
- Expression indexes and partial indexes that Prisma cannot represent.
- Required PostgreSQL extensions, including pgcrypto where the application uses it.

Do not assume that `prisma db push` alone creates a production-ready database.
The fresh-install SQL baseline must create and verify all required database objects.

## Safe development rules

- CI may use `prisma db push` only against its disposable PostgreSQL service.
- Never run `prisma db push`, `prisma migrate deploy`, or unreviewed SQL against
  the current Supabase database.
- Treat Supabase Production as the current hosted test environment until a separate
  staging project is configured and verified.
- Keep credentials out of Git, browser bundles, logs, and chat.
- Use a least-privileged application database role rather than a PostgreSQL
  superuser for runtime connections.

## Fresh-install baseline work still required

1. Define a canonical PostgreSQL 17 schema baseline for a completely empty database.
2. Include required extensions, tables, constraints, indexes, triggers, and grants.
3. Remove dependencies on Supabase-managed schemas such as `auth` and
   `realtime` from the standalone baseline.
4. Ensure the Prisma schema and SQL baseline agree.
5. Test the baseline from an empty disposable PostgreSQL 17 database.
6. Run end-to-end business and security tests before declaring the branch deployable.

No production database changes are authorized by this document.
