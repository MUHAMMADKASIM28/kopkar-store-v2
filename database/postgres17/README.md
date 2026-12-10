# PostgreSQL 17 fresh-install baseline

This directory defines the portable database objects needed after Prisma creates
the relational schema. It is intended for a **new, empty PostgreSQL 17 database**.

## Current hosting arrangement

- Application: Vercel.
- PostgreSQL: Supabase PostgreSQL for now.
- Object storage: Supabase Storage through its S3-compatible endpoint.
- Later: replace the database and S3 endpoint/credentials with VPS PostgreSQL
  and an independent S3-compatible service. No VPS is required for the current
  setup.

## Fresh database provisioning (future VPS or disposable CI)

1. Create an empty PostgreSQL 17 database and a dedicated application login.
   Do not use the PostgreSQL superuser as the application's runtime role.
2. Set `DATABASE_URL` to that database.
3. Install locked dependencies and generate the Prisma client:
   `npm ci`, then `npx prisma generate`.
4. Apply the Prisma schema to the empty database with
   `npx prisma db push`.
5. Apply `database/postgres17/after-prisma.sql` using a database owner/admin
   connection. It provisions `pgcrypto` in the `extensions` schema, applies
   business constraints, and installs portable triggers for verified member
   identity snapshots and order status history.
6. Run the validation checks in the GitHub Actions workflow.

Prisma is the source of truth for tables, columns, foreign keys, and indexes
represented in `prisma/schema.prisma`. The SQL supplement is the source of
truth for the two trigger behaviors that Prisma cannot express.

## Important exclusions

This baseline must not create Supabase-specific `auth` or `realtime` schema
dependencies, `auth.uid()` policies, Supabase Auth foreign keys, or
`realtime.send()` triggers. The application owns authentication and sessions.
Keep all application database access server-side and use a least-privileged
runtime role.

The admin password verifier calls `extensions.crypt` and `extensions.gen_salt`.
The baseline installs `pgcrypto` in the `extensions` schema. The runtime
application role must have `USAGE` on that schema and `EXECUTE` on the required
functions. Keep extension functions schema-qualified; do not assume `pgcrypto`
is installed in `public`.

## Safety

- This is a fresh-install recipe, not an in-place migration.
- Do not run `prisma db push` or this SQL supplement against the live Supabase
  project as part of this work.
- Existing Supabase data and files remain where they are.
- Never put database passwords, JWT secrets, or S3 credentials in this folder
  or in Git.
- The full application SQL-function inventory (authentication rate limiting,
  checkout, admin order operations, manual sales, and stock operations) still
  needs a portability review before this baseline is considered complete.
