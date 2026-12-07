# Prisma schema baseline

This schema is a read-only snapshot of the existing `public` schema in the Kopkar Store
Supabase PostgreSQL project, captured on 2026-12-07. It is not a migration and is not
connected to application runtime yet.

## Safety rules

- Do not run `prisma migrate dev`, `prisma migrate deploy`, or any DDL against the
  production database as part of this baseline step.
- Do not run `prisma db push` against the existing database.
- Do not use this snapshot as a migration source until the differences below have been
  resolved and reviewed.
- Existing Supabase SQL functions, triggers, RLS policies, Storage policies, and their
  grants are not represented by Prisma models. They must be inventoried and migrated
  deliberately; do not drop them as a side effect of a Prisma schema diff.

## Known differences that require explicit handling

1. `public.users.id` and `public.admin_sessions.user_id` currently reference
   `auth.users(id)`. These provider-specific foreign keys are intentionally not
   represented as application relations here. The data must be preserved while those
   constraints are removed in a later, reviewed Supabase-to-standalone cutover.
2. `discounts.product_ids` is a nullable PostgreSQL `text[]`. Prisma ORM 7 does not
   support nullable scalar-list fields, so it is declared as `Unsupported("text[]")?`.
   Until the column is normalized in a separately approved migration, access it only
   through parameterized Prisma raw SQL and handle SQL NULL explicitly.
3. PostgreSQL CHECK constraints are not represented in this schema. Preserve their
   definitions in reviewed SQL migrations and add matching application validation.
4. Partial and expression indexes are not fully representable in Prisma Schema Language
   7. This includes the rate-limit indexes, active-product category index, default-address
   partial unique index, and the lower/trim expression indexes. Preserve them in SQL and
   verify them after every schema migration.
5. The live database currently contains legacy Supabase Storage URLs in product images,
   banners, and payment proofs. These must be converted to stable object keys before
   changing the storage provider. Do not overwrite or discard the original values until
   the objects have been copied and verified.

## Next implementation steps

1. Pin a supported Prisma ORM 7 toolchain and Node.js 24 LTS for development/CI.
2. Generate and validate Prisma Client from this schema without connecting it to production.
3. Establish the existing-database migration baseline without executing DDL.
4. Implement repositories/services and migrate application database access incrementally.
5. Implement the S3-compatible Storage Service and a verified object-key migration.
6. Only after tests pass, plan the Supabase Auth and Storage cutover separately.

The application must continue using the existing database and storage paths until each
migration stage is complete and verified.
