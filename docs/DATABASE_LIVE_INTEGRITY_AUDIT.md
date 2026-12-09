# Live Database Integrity Audit (Read-only)

Date: 2026-12-09  
Supabase project: `lhpvxbtnubbrxytqvzes`  
Scope: `public` schema, Prisma snapshot comparison, and aggregate data-integrity checks.

## Safety

All Production checks in this audit used read-only `SELECT` queries against PostgreSQL catalogs or aggregate data. No DDL, DML, grants, migration, or data repair was executed.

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

## Required next steps

1. Recover the missing historical migration SQL or produce a separately reviewed current-state SQL baseline; do not fabricate historical migrations from names.
2. Ensure any reconstructed/baseline SQL preserves all CHECK constraints and SQL-only expression indexes listed above.
3. Test the full baseline on disposable PostgreSQL, including the SQL-only objects, before any Production change.
4. Keep Production read-only until migration history and a rollback plan are independently reviewed.

## Conclusion

The sampled live data checks found no arithmetic, order-item, expired-session, or QRIS/Kopocket unpaid-fulfillment inconsistencies. The 17 nullable-member orders are completed store transactions. Prisma's disposable schema test is useful but is not a complete reproduction of Production because CHECK constraints and expression indexes need SQL-level handling. Migration-history drift remains a separate release blocker.
