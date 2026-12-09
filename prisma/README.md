# Prisma schema baseline

Read-only snapshot of the existing Supabase PostgreSQL `public` schema, inspected on
2026-12-07. It describes the live database and is not a migration. The snapshot includes
17 application tables and their columns, primary keys, ordinary foreign keys, and the
relations needed by Prisma Client.

## Safety

- Never run `prisma migrate dev`, `prisma migrate deploy`, or `prisma db push` against
  the production database as part of this baseline.
- Do not use `prisma db pull` with write options or apply generated DDL without review.
- SQL functions, triggers, RLS policies, Storage policies, grants, publication settings,
  CHECK constraints, and partial indexes are not fully represented by Prisma models.
  Preserve and review them separately.
- No application code has been switched to Prisma yet. Existing Supabase access remains
  in place until each feature has been migrated and tested.

## Known provider dependencies

1. `public.users.id` currently references `auth.users(id)` in the live database. A manual SQL cutover draft is stored at `docs/sql/standalone-admin-auth-cutover.sql`.
2. `public.admin_sessions.user_id` currently references `auth.users(id)` in the live database; the draft replaces it with a reference to `public.users(id)`.
3. `public.admin_credentials.user_id` references `public.users(id)`.

The first two foreign keys intentionally are not modelled as Prisma application
relations. Removing them requires a separate reviewed data-preserving cutover. Do not
drop or rewrite these constraints as part of Prisma setup.

The manual cutover SQL draft is stored under `docs/sql/`, outside the configured
`prisma/migrations/` directory. Do not put standalone SQL drafts in Prisma's migration
folder; that folder is reserved for Prisma's timestamped migration directories.

## PostgreSQL types and constraints

- `discounts.product_ids` is nullable `text[]`. It is declared as
  `Unsupported("text[]")?` because Prisma ORM 7 cannot model a nullable scalar list.
  Until this is normalized in a separately approved migration, use parameterized Prisma
  raw SQL and handle SQL NULL explicitly.
- Database CHECK constraints must remain in SQL and must be mirrored by application
  validation. Current checks include:
  - `admin_sessions`: expiry after creation; token hash is 64 lowercase hex characters.
  - `discounts`: type, positive value, percent maximum, scope and product_ids consistency.
  - `order_items`: non-negative price/subtotal/discount and positive quantity.
  - `orders`: non-negative subtotal/total/discount, allowed fulfillment/payment values.
  - `products`: non-negative price and stock.
  - `stock_movements`: allowed movement type and balance arithmetic.
  - `users`: role must be `admin`.

## Partial and expression indexes

The schema enables Prisma's `partialIndexes` Preview feature and models the live partial
indexes that Prisma can represent without changing their predicates:

- `admin_login_attempts_ip_recent_idx`
- `admin_sessions_auth_session_id_idx`
- `login_attempts_ip_failed_recent_idx`
- `idx_products_category`
- `uq_user_addresses_default`

Two live indexes use PostgreSQL expression keys and are not fully expressible in Prisma
Schema Language yet. Preserve them in reviewed SQL migrations:

- `admin_login_attempts_email_recent_idx` on `lower(email)`
- `login_attempts_member_failed_recent_idx` on `lower(trim(no_anggota))`

The `partialIndexes` feature is Preview. Validate generated migrations carefully and
compare against `pg_indexes` after every future schema change.

## Storage migration requirement

The live database contains legacy Supabase Storage URLs in product images, banners,
and payment proofs. A read-only audit counted 13 legacy Supabase URLs in
`orders.payment_proof_url`. Convert values to stable object keys only after copying each
object to the destination S3-compatible provider and verifying its content. Keep the old
object and URL available until verification and rollback windows have passed.

## Next steps

1. Validate this schema with the pinned Prisma ORM 7 CLI and generate Prisma Client.
2. Configure a Prisma PostgreSQL driver adapter without switching any existing query.
3. Establish a non-destructive migration baseline and compare it with the live schema.
4. Migrate repositories/services incrementally, preserving transaction invariants.
5. Add an S3-compatible Storage Service and migrate objects with verification.
6. Plan Supabase Auth, Storage, and Realtime cutovers separately.

No database DDL or data mutation is part of this baseline.


## Standalone application runtime

Application code uses Prisma for PostgreSQL and the AWS SDK S3-compatible storage
service. Supabase JS/SSR SDKs are not part of the application runtime. The one-time
object copy script is the only part that needs source Supabase URL and service-role
credentials. The application database may still temporarily be hosted by Supabase
PostgreSQL through DATABASE_URL; this is a provider setting, not a Supabase API
dependency.
