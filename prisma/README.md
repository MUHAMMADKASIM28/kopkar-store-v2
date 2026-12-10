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

## Prisma migration history

The branch is preparing a **fresh-install baseline** for a new, empty PostgreSQL
database. The initial migration must contain both:

1. The SQL generated from `prisma/schema.prisma`.
2. The reviewed PostgreSQL-specific supplement in
   `database/postgres17/after-prisma.sql` (CHECK constraints, pgcrypto, and
   application triggers).

Generate the initial migration from the repository root:

```bash
npm ci
npm run db:migration:baseline
```

This creates:

- `prisma/migrations/0_init/migration.sql`
- `prisma/migrations/migration_lock.toml`

Review the complete SQL before committing it. The generator refuses to overwrite
an existing `0_init/migration.sql`. Do not edit or regenerate a migration that has
already been applied to a shared database; create a new migration instead.

After the initial SQL has been reviewed and committed, CI should create a blank
PostgreSQL 17 database and apply it using `prisma migrate deploy`, then run the
runtime-role, trigger, and bootstrap checks. Until that generated migration file
exists and CI validates it, the current CI `db push` test remains only a temporary
schema validation step, not a migration-history test.

For a new, empty database, `prisma migrate deploy` applies `0_init` normally.
An existing database is different: it must first be compared with the baseline and
only then be baselined with `prisma migrate resolve --applied 0_init` if the schema
matches exactly. **Do not run the baseline generator, `migrate deploy`, or
`migrate resolve` against the current Supabase database as part of this work.**
No existing Supabase database or production environment is being changed.

## Safe development rules

- CI may use `prisma db push` only against its disposable PostgreSQL service while
  the migration baseline is being prepared.
- Never run `prisma db push`, `prisma migrate deploy`, or unreviewed SQL against
  the current Supabase database.
- Treat Supabase Production as the current hosted test environment until a separate
  staging project is configured and verified.
- Keep credentials out of Git, browser bundles, logs, and chat.
- Use a least-privileged application database role rather than a PostgreSQL
  superuser for runtime connections.

## Fresh-install baseline status

The PostgreSQL 17 SQL supplement in `database/postgres17/` is tested by GitHub
Actions against a disposable empty PostgreSQL 17 service, including business
constraints, order identity/status triggers, the restricted runtime role, and
the one-time first-admin bootstrap.

The Prisma migration history is not complete until the generated
`prisma/migrations/0_init/migration.sql` has been reviewed, committed, and tested
through `prisma migrate deploy` in CI. This work does not modify the current
Supabase project. Complete provider-specific staging, backup/restore, and
end-to-end smoke tests before any production cutover.
