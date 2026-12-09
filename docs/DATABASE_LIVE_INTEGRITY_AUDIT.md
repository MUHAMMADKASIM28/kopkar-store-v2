# Live Database Integrity Audit (Read-only)

Date: 2026-12-09  
Supabase project: `lhpvxbtnubbrxytqvzes`  
Scope: `public` schema, Prisma snapshot comparison, aggregate data-integrity checks, transaction functions, and triggers.

## Safety

All Production checks in this audit used read-only `SELECT` queries against PostgreSQL catalogs, Auth issue checks, or aggregate data. No DDL, DML, grants, migration, or data repair was executed.

## Findings

### 1. Current schema and Prisma snapshot

- The live database contains 17 public application tables, corresponding to the 17 models in `prisma/schema.prisma`.
- The live database has the expected primary keys, foreign keys, and indexes represented by the current Prisma snapshot.
- Two expression indexes are SQL-only and are documented in the Prisma schema comments:
  - `admin_login_attempts_email_recent_idx` on `lower(email)`.
  - `login_attempts_member_failed_recent_idx` on `lower(trim(no_anggota))`.
- `discounts.product_ids` is PostgreSQL nullable `text[]`; the Prisma model intentionally uses `Unsupported("text[]")?`.
- Live PostgreSQL also contains CHECK constraints that are not represented in Prisma schema language. A clean-database `prisma db push` test therefore validates the Prisma-representable snapshot, but does **not** prove that these SQL-only CHECK constraints are recreated.

### 2. SQL-only CHECK constraints present in Production

The following constraints were observed in `pg_constraint` and must be preserved by any future baseline/migration strategy:

- `admin_sessions_expiry_after_creation`
- `admin_sessions_token_hash_format`
- `discounts_percent_range`
- `discounts_scope_check`
- `discounts_scope_validation`
- `discounts_type_check`
- `discounts_value_check`
- `order_items_discount_amount_check`
- `order_items_price_check`
- `order_items_qty_check`
- `order_items_subtotal_check`
- `orders_discount_amount_check`
- `orders_fulfillment_status_check`
- `orders_fulfillment_type_check`
- `orders_payment_method_check`
- `orders_payment_status_check`
- `orders_subtotal_check`
- `orders_total_check`
- `products_price_check`
- `products_stock_check`
- `stock_movements_balance`
- `stock_movements_type_check`
- `users_role_check`

These are not defects in the live database. They are additional database invariants outside the current Prisma schema representation. Preserve them in SQL migration history or a separately reviewed SQL baseline. The catalog reported 56 total constraints in `public`; all 56 are validated.

### 3. Aggregate integrity checks

All following counts were obtained from read-only aggregate queries:

| Check | Findings |
|---|---:|
| Orders where `total <> subtotal - discount_amount` | 0 |
| Order items where `subtotal <> price * qty` | 0 |
| QRIS/Kopocket orders in processing/shipped/completed while not paid | 0 |
| Expired customer sessions still stored | 0 |
| Expired admin sessions still stored | 0 |
| Orders without order items | 0 |
| Orders with `member_id IS NULL` while `member_no IS NOT NULL` | 17 |

The 17 orders without `member_id` are all `fulfillment_type = 'store'` completed transactions. They are split across the expected offline payment methods/statuses (Kopocket, kredit, QRIS, and tunai). This is consistent with offline/store-sale records and is not classified as an orphaned customer order.

### 4. Index health and review note

- The live catalog reported 44 indexes in `public`; all 44 were valid and ready (0 invalid, 0 not-ready).
- All 56 constraints in `public` were validated (0 unvalidated).

The live database has non-unique indexes `idx_members_no_anggota` and `idx_members_nik` in addition to unique indexes on the same columns (`members_no_anggota_key`, `members_nik_key`). These are potential redundant indexes, but no index was dropped. Review query plans and Supabase index-usage data over representative workload before considering removal.

### 5. Transaction functions and stock safety

Read-only inspection of the live function definitions found:

- `checkout_order` validates the fulfillment/payment methods, member ID, item array shape, product identifiers, and per-entry quantities. It ignores client-supplied prices/discounts and recalculates them from live product/discount records.
- Checkout locks product rows using `FOR UPDATE`, checks active status and available stock, creates the order and item snapshots, decrements stock, and writes `stock_movements` within the same database transaction.
- `cancel_customer_order` locks the order row, checks ownership using the supplied member ID, and permits customer cancellation only while fulfillment is pending and payment is unpaid. It locks each product, restores stock, writes a cancellation stock movement, and updates the order in the same transaction.
- `admin_update_order` locks the order row and enforces the payment/fulfillment state transitions. QRIS/Kopocket cannot enter processing/shipped/completed unless paid; completion marks COD/credit as paid. Cancellation is blocked for paid or already shipped/completed orders, and restores stock transactionally.
- `admin_save_product_atomic` and `record_manual_sale_atomic` lock product rows and write corresponding stock movements as part of the same transaction.

These definitions provide good transactional safeguards. This was a static inspection of database code, not a live simulation of concurrent checkout/cancellation or every possible status transition; staging integration tests are still required.

### 6. SECURITY DEFINER functions, privileges, and triggers

- The inspected `SECURITY DEFINER` functions are owned by `postgres`. Public business RPCs are executable only by `service_role` and `postgres`; they are not granted to `anon` or `authenticated`.
- `private.is_admin_user()` is executable by `authenticated` and `postgres`, uses an empty search path, and checks the authenticated user ID, JWT session ID, active admin session, and 15-minute activity window.
- Four public functions still declare `search_path = public`: `checkout_order`, `cancel_customer_order`, `sync_order_member_identity`, and legacy `verify_member_login`. Their inspected table references are schema-qualified, and application roles do not have CREATE on `public`; no direct exploit was demonstrated. Nevertheless, prefer an empty or trusted-only search path for SECURITY DEFINER functions and schema-qualify every object reference.
- `create_customer_session` has two overloads. Both are service-role-only and use `pg_catalog, public`; one accepts an explicit expiry, while the older overload sets a 30-day expiry. Confirm which overload is still called by application code before retiring anything.
- Legacy `verify_member_login` and `public.is_admin()` remain in the catalog. Their execute privileges are restricted to `service_role` and `postgres`; no removal was attempted. Check application references and migration history before deciding whether they are obsolete.
- Seven non-internal public triggers were found: updated-at triggers for carts, members, orders, products, and user_addresses; an order member-identity synchronization trigger; and the order Realtime invalidation trigger.
- `notify_order_realtime_change()` uses an empty search path and emits only a generic invalidation signal, not order/customer details.
- `sync_order_member_identity()` is a SECURITY DEFINER trigger function and fills missing order customer identity fields from `members`. It currently uses `search_path = public`, which should be included in the hardening review.

No function, trigger, grant, or policy was modified.

### 7. Supabase Auth security advisor

The current Supabase security issue check reports one warning: leaked-password protection is disabled. Supabase Auth can check passwords against known compromised-password data. This is an Auth project setting, not a Prisma schema defect. Enabling it should be reviewed and tested for the admin/member login flows before changing Production settings.

## Required next steps

1. Recover the missing historical migration SQL or produce a separately reviewed current-state SQL baseline; do not fabricate historical migrations from names.
2. Ensure any reconstructed/baseline SQL preserves all CHECK constraints and SQL-only expression indexes listed above.
3. Review the four SECURITY DEFINER functions with `search_path = public`, plus the two `create_customer_session` overloads and legacy login/admin functions. Confirm application references before any function changes.
4. Test checkout, cancellation, manual sale, admin status transitions, and concurrency on disposable/staging PostgreSQL.
5. Review leaked-password protection in Supabase Auth and test login behavior before enabling it in Production.
6. Keep Production read-only until migration history and a rollback plan are independently reviewed.

## Conclusion

The sampled live data checks found no arithmetic, order-item, expired-session, or QRIS/Kopocket unpaid-fulfillment inconsistencies. The 17 nullable-member orders are completed store transactions. Database function inspection found sound row-locking and transactional stock handling in the main sales flows, alongside a small set of SECURITY DEFINER search-path and legacy-function items to review. Prisma's disposable schema test is useful but is not a complete reproduction of Production because CHECK constraints and expression indexes need SQL-level handling. Migration-history drift remains a separate release blocker.
