# Database migration history reconciliation

Status: BLOCKER — do not deploy SQL migrations until reconciled.
Checked: 2026-12-09.
Scope: read-only comparison of the Supabase project's migration history and
`supabase/migrations/` on `audit/commercial-readiness-fixes`.

## What was compared

- Remote history: Supabase migration history returned by the project management API.
- Local source: filenames in `supabase/migrations/` on the audit branch.
- Live structure: read-only inspection of PostgreSQL tables, columns, constraints,
  indexes and triggers.

No migration was applied, no migration history was edited, and no Production data or
schema was changed.

## Findings

The remote history contains 24 entries. The branch contains 26 SQL migration files.

### 1. Thirteen matching migration names use different version prefixes

| Migration name | Version recorded remotely | Version in repository |
|---|---:|---:|
| admin_auth_session_binding | 20261203061146 | 202612030001 |
| enforce_admin_auth_session | 20261203065616 | 202612030002 |
| admin_product_atomic_actions | 20261204082000 | 20261204090000 |
| bootstrap_standalone_admin_credentials | 20261204082549 | 20261204100000 |
| decouple_store_sale_from_supabase_auth | 20261204082828 | 20261204110000 |
| move_admin_order_and_account_ops_to_jwt | 20261204083030 | 20261204120000 |
| remove_legacy_supabase_admin_policies | 20261204083500 | 20261204130000 |
| revoke_direct_private_table_access | 20261204083541 | 20261204140000 |
| fix_standalone_admin_email_validation | 20261204083702 | 20261204150000 |
| restore_legacy_admin_compatibility_until_jwt_cutover | 20261204084146 | 20261204160000 |
| decouple_admin_users_from_supabase_auth | 20261208072622 | 202612080001 |
| decouple_admin_sessions_from_supabase_auth | 20261208074735 | 202612080002 |
| link_admin_sessions_to_application_users | 20261208074826 | 202612080003 |

Supabase CLI identifies migrations by version prefix. A filename with a different
prefix is not automatically recognized as the already-applied remote migration, even
if its descriptive name is the same. Therefore, these files may be interpreted as
pending migrations. Their SQL must not be blindly applied again.

### 2. Eight migrations recorded remotely have no corresponding file in this branch

| Remote version | Migration name |
|---|---|
| 20261203071300 | broadcast_order_change_notifications |
| 20261203073143 | make_order_change_broadcast_public |
| 20261203073659 | restore_public_order_change_broadcast |
| 20261203082858 | tighten_internal_rpc_and_trigger_privileges |
| 20261204030951 | harden_admin_definer_search_paths |
| 20261209010331 | move_admin_auth_function_to_private_schema |
| 20261209010415 | consolidate_users_select_rls_policies |
| 20261209023242 | grant_extensions_schema_usage_to_kopkar_app |

The remote migration-history API exposes version/name metadata, not the original SQL
body. These missing SQL files cannot safely be reconstructed from the migration names
alone. The current live schema can be introspected, but that does not recover the
original intent or every intermediate operation.

### 3. Ten local files are not present in the remote migration history

- 202611300001_security_hardening
- 202611300002_fix_product_text_ids
- 202611300003_order_state_machine
- 202611300004_discount_rules
- 202611300005_order_member_identity
- 202612020001_online_order_number_format
- 202612020002_offline_sale_discount_snapshots
- 202612020003_offline_sale_transaction_date
- 20261204170000_finalize_standalone_jwt_cutover
- 20261209050000_order_status_audit_log

Some of these may represent earlier manually applied SQL, a historical migration
sequence that was never registered, or genuinely pending work. The available metadata
does not establish which. In particular, the final JWT cutover and order status audit
log must not be presumed applied.

## Required remediation before any SQL deployment

1. Obtain the original SQL bodies for the eight missing remote migrations from the
   historical source/backup that produced them, or reconstruct a reviewed schema
   baseline from a complete read-only dump of the live database.
2. Compare each of the thirteen differently versioned files with the corresponding
   applied migration body. Do not infer equivalence from matching names.
3. Determine whether the ten local-only migrations were applied manually, superseded,
   intentionally deferred, or are pending. Validate each against the live schema.
4. Produce one canonical ordered migration history for a clean PostgreSQL database.
5. Test the canonical history against a disposable/staging PostgreSQL instance and
   compare its resulting schema, functions, triggers, indexes, policies and grants
   with the inspected live schema.
6. Only then plan any production migration-history repair or deployment, with explicit
   owner approval and a verified backup/rollback plan.

## Operational guardrail

Until the reconciliation is complete, do not run:

- `supabase db push`
- `supabase migration up`
- `prisma migrate deploy`
- `prisma db push`

The application can continue using the current live database. This finding blocks a
safe, reproducible database rebuild or provider migration; it does not mean that the
current live database is necessarily corrupt.
## Additional source-recovery check (2026-12-09)

A follow-up read-only search checked the migration directories on every accessible
branch containing the Supabase migration folder: `audit/commercial-readiness-fixes`,
`audit/security-hardening`, `backup/pre-remediation-20261204`,
`refactor/prisma-s3-foundation`, `security/remediation-20261204`, and
`security/remediation-jwt`. None contains the eight missing remote SQL files under
their recorded names. GitHub commit search for those eight exact migration names also
returned no matching commits. The repository's `main` branch currently has no
`supabase/migrations/` directory.

This narrows the recovery path: the original SQL is not present in the currently
accessible repository branches or indexed commit search. It may still exist in an
external backup, a developer's local clone, Supabase CLI cache, or another source not
available through this repository inspection. Do not fabricate replacement historical
migrations from their names. If originals cannot be recovered, treat a fresh baseline
as a separately reviewed snapshot, not as a reconstruction of the original migration
history.
## Live catalog cross-check for the eight unavailable migration bodies

A second read-only catalog inspection was performed after the repository source search.
It confirms several current-state effects associated with the missing migration names.
This is evidence of the current live state only; it is not proof that the historical SQL
bodies or their exact order have been recovered.

| Missing migration | Current catalog evidence | Assessment |
|---|---|---|
| broadcast_order_change_notifications | `public.notify_order_realtime_change()` exists as SECURITY DEFINER; enabled trigger `orders_realtime_notify` is attached to `public.orders`. | Current notification trigger/function exists. |
| make_order_change_broadcast_public | Same notification trigger/function is present. | The intermediate public-broadcast state cannot be inferred from today's catalog. |
| restore_public_order_change_broadcast | Same notification trigger/function is present. | Current end state exists; original intermediate change is not recoverable from catalog. |
| tighten_internal_rpc_and_trigger_privileges | Sensitive admin/order RPCs inspected are executable by `service_role` and `postgres`, not `anon` or `authenticated`; notification trigger function has the same restricted execute grants. | Sampled current grants match the intended restriction; full grant inventory is still needed for a complete baseline. |
| harden_admin_definer_search_paths | Sampled SECURITY DEFINER functions have an empty pinned search path or an explicit `public` path; `anon`, `authenticated`, `kopkar_app`, and `service_role` do not have CREATE on `public`, `private`, or `extensions`. | Search-path hardening is visible on sampled functions; verify every SECURITY DEFINER routine in the final baseline. |
| move_admin_auth_function_to_private_schema | `private.is_admin_user()` exists; the users policies call it. A legacy `public.is_admin()` still exists but is only executable by `service_role` and `postgres`. | Current private-schema function placement is confirmed. |
| consolidate_users_select_rls_policies | `public.users` currently has one SELECT policy (`users_select_self_or_admin`) plus separate INSERT, UPDATE, DELETE policies and a `kopkar_app_server_access` policy. | One SELECT policy is present; current policy set is consolidated at the catalog level. |
| grant_extensions_schema_usage_to_kopkar_app | `has_schema_privilege('kopkar_app','extensions','USAGE')` returns true. | Current grant is confirmed. |

The Supabase security advisor also reports leaked-password protection disabled for Supabase
Auth. This is an account-level Auth hardening item, not a Prisma schema discrepancy; track
it separately before a public commercial launch. The performance advisor reports three
unused indexes; do not drop them solely on that basis without workload review.

## Prisma runtime boundary

The repository's current application code has not yet switched feature actions to Prisma;
`lib/db/prisma.ts` describes Prisma as infrastructure-only until each service is migrated
and tested. The CI workflow validates/generates Prisma Client and builds the app, but it
does not prove a live Prisma connection, least-privilege runtime role, or transaction
behavior. The example `DATABASE_URL` currently uses the PostgreSQL `postgres` user; before
commercial rollout, use a dedicated least-privilege application role and verify its
required schema/function grants on staging. No Production grants were changed during this
audit.
## Disposable PostgreSQL smoke test added to CI

The Prisma foundation workflow now starts an ephemeral PostgreSQL 16 service for each
validation run, applies the current Prisma schema to that disposable database with
`prisma db push`, and executes a parameterized Prisma Client runtime query through
`@prisma/adapter-pg`. This exercises schema application and an actual client connection
without touching Supabase Production.

This smoke test is intentionally not described as a migration-history test: it applies
the current Prisma model snapshot, not the historical Supabase SQL migration sequence.
It also does not validate application transaction behavior or the production runtime
role's least-privilege grants. Those require a reviewed staging setup.
