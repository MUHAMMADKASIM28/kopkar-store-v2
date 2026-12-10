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

## Fresh-install baseline status

The branch now contains a PostgreSQL 17 fresh-install baseline in
`database/postgres17/`. It is tested by GitHub Actions against a disposable
empty PostgreSQL 17 service, including Prisma schema creation, business
constraints, order identity/status triggers, the restricted runtime role, and
the one-time first-admin bootstrap.

This CI validation does not modify the current Supabase project and does not
authorize applying the baseline to an existing database. Use it only for a
new empty database, then complete provider-specific staging and end-to-end
smoke tests before any production cutover.
