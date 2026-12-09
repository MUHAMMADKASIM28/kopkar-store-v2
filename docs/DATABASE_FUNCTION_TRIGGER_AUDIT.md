# Live Database Function and Trigger Audit

Date: 2026-12-09  
Supabase project: `lhpvxbtnubbrxytqvzes`  
Scope: read-only inspection of PostgreSQL function definitions, EXECUTE privileges, trigger definitions, and current application server actions on `audit/commercial-readiness-fixes`.

## Safety

All Production database inspection used read-only catalog queries. No functions were called, no DDL/DML was executed, and no Production objects or data were changed.

## 1. Function execution privileges

For the inspected business and `SECURITY DEFINER` functions, PostgreSQL reports:
- `anon`: EXECUTE = false
- `authenticated`: EXECUTE = false
- `service_role`: EXECUTE = true

This includes checkout, customer cancellation, admin order status, product save/delete, admin authentication, member authentication, manual store sale, customer session management, and legacy order functions. This is a positive security boundary: browser-facing roles cannot call these privileged RPC functions directly.

## 2. Current application path versus legacy RPCs

The active branch's current server actions use Prisma transactions directly for:
- Customer checkout (`app/actions/checkout.ts`)
- Customer cancellation (`app/actions/order.ts`)
- Admin order status changes (`app/actions/admin-orders.ts`)
- Offline store sales (`app/actions/admin-store-sale.ts`)

The checkout action validates the customer cookie session server-side, aggregates duplicate product IDs, locks product rows in deterministic order, recalculates price/discount from database rows, and writes order/items/stock movements in one Prisma transaction. Client-supplied prices are not used.

The cancellation and admin status actions similarly use transactions and row locks before restoring stock or changing order/payment state.

The following database RPCs remain in Production but are not invoked by the inspected current server action files:
- `checkout_order`
- `cancel_customer_order`
- `admin_update_order`
- `create_new_order`
- `record_manual_sale_atomic`
- Legacy member/session RPCs noted below.

This is important because some older RPC implementations have business-rule behavior that differs from the active Prisma actions. For example:
- `create_new_order` trusts caller-supplied price/name values and does not use the same deterministic product-row locking and strict quantity validation as the current checkout action. It is currently not executable by `anon` or `authenticated`, but remains executable by `service_role`.
- `cancel_customer_order` only permits pending + unpaid orders, while the current Prisma action also permits the defined `cod_pending` cash case.
- `admin_update_order` has older payment-completion behavior that should not be assumed identical to the current Prisma admin action.

Recommendation: do not route application traffic back to these legacy RPCs. Before removing or revoking them, verify all external callers and keep the change for a separately reviewed migration.

## 3. Session RPC overloads

Two `create_customer_session` overloads exist and are executable only by `service_role`:
- Five-argument version accepts explicit expiry, validates it is future and no more than 30 days.
- Three-argument legacy version sets expiry to 30 days.

The current application login action creates the JWT and hashed session record through Prisma directly (30-day absolute token expiry); `lib/auth/customer-session.ts` additionally enforces a 30-minute idle timeout while validating the cookie JWT and hashed token record. The legacy three-argument RPC should not be reused for new code because its fixed 30-day expiry is inconsistent with the current session policy.

Other legacy member/session functions also remain:
- `verify_member_login` uses older member column names such as `NO. ANG`, `SAP`, and `NIK`, unlike the current normalized member model.
- `authenticate_member_with_rate_limit` is also not invoked by the current login action. The active `app/login/actions.ts` performs the rate-limit checks, member match, attempt logging, and session creation through Prisma transactions. Do not assume an RPC is active merely because it exists.

## 4. SECURITY DEFINER search_path

Most privileged functions pin an empty search path or `pg_catalog`. A small group still uses a non-empty path:
- `checkout_order`: `public`
- `cancel_customer_order`: `public`
- `sync_order_member_identity`: `public`
- `verify_member_login`: `public`
- `create_customer_session` overloads: `pg_catalog, public`
- `touch_customer_session`: `pg_catalog, public`

Several of these are legacy RPCs and are not used by the current Prisma server actions inspected. The order identity trigger function references `public.members` explicitly. Nonetheless, for a consistent hardening standard, future reviewed SQL should use `SET search_path = ''` and schema-qualify every non-catalog object. Do not change live function definitions ad hoc.

## 5. Trigger inventory

All seven non-internal triggers on public tables are enabled in origin mode:

| Table | Trigger | Event | Purpose |
|---|---|---|---|
| carts | trg_carts_updated | BEFORE UPDATE | Set updated_at |
| members | trg_members_updated | BEFORE UPDATE | Set updated_at |
| orders | orders_realtime_notify | AFTER INSERT OR UPDATE | Publish generic realtime invalidation |
| orders | trg_orders_updated | BEFORE UPDATE | Set updated_at |
| orders | trg_sync_order_member_identity | BEFORE INSERT OR UPDATE OF member_id | Fill member identity snapshot fields |
| products | trg_products_updated | BEFORE UPDATE | Set updated_at |
| user_addresses | trg_user_addresses_updated | BEFORE UPDATE | Set updated_at |

The realtime function publishes only a generic `changed: true` signal; it does not include order/customer details. The member identity trigger fills missing name/email/member number/SAP/NIK fields from `members` when an order has a member_id.

## 6. Order status audit log gap

The live database has `order_status_log` and its order/time index, but no trigger on `orders` writes to that table. A scan of the 14 server-action files on the audit branch found no reference to `orderStatusLog` or `order_status_log`.

An aggregate read-only query confirmed the table currently contains 0 rows across 0 orders. Therefore, although the table exists, automatic status-change history is not currently demonstrated by the inspected application path. This is a functional audit gap, not a proven data corruption issue. Decide whether status history is a required commercial control; if yes, design an atomic write in the same transaction as each payment/fulfillment status change, or a carefully scoped trigger, then test on disposable PostgreSQL first.

## 7. Stock movement consistency sample

A read-only comparison of each product's current stock against its latest stock movement found:
- 16 of 25 products: latest movement balance matches current product stock.
- 0 products: mismatch between latest movement balance and current stock.
- 9 products: no stock movement row exists.

The nine products without movement rows may be legacy/imported opening balances. This is not automatically an error, because movement history may have started after initial product creation. Confirm opening-balance policy before treating missing initial movements as defects.

## 8. Recommended follow-up

1. Keep current Prisma transaction paths; do not re-enable old RPC paths without review.
2. Confirm and document that no external caller uses `create_new_order` or the legacy session/member RPC overloads.
3. Decide whether order status history is required and implement/test it in a separate change if approved.
4. Standardize remaining SECURITY DEFINER functions on empty search_path in reviewed migrations, not direct Production edits.
5. Add integration tests for concurrent checkout, duplicate item IDs, concurrent cancellation, repeated status updates, and offline sale rollback.
6. Reconcile historical Supabase migration drift before any Production migration.

## Conclusion

The inspected privileged RPCs are not directly executable by `anon` or `authenticated`; they are restricted to `service_role` and postgres. Current app paths use Prisma transactions rather than those RPCs. The main follow-up risks are stale privileged RPCs with older semantics, inconsistent search_path conventions in some functions, and the absence of demonstrated writes to `order_status_log`. Production remains unchanged.

## 9. Offline store-sale lock ordering follow-up

A code review of `recordAdminStoreSale` found that the action originally acquired product row locks in the order supplied by the browser. Two concurrent offline sales containing the same products in opposite order could therefore contend in opposite lock order and increase deadlock risk. Duplicate product IDs were also processed as separate lines.

The audit branch now normalizes offline-sale items before entering the transaction:
- Duplicate product IDs are aggregated.
- Product IDs are sorted lexicographically before the transaction acquires row locks.
- The aggregated quantity for one product is capped at 100,000 units.
- The same normalized item list is used for product validation, order-item snapshots, stock decrement, and stock movement records.

This is a preventive lock-ordering improvement, not proof that all transaction races are eliminated. The PostgreSQL disposable CI workflow validates schema/runtime/build but does not yet execute concurrent business-action integration tests. Add staging/disposable integration tests for two simultaneous sales with overlapping products in reverse input order, plus checkout-versus-sale and cancellation-versus-sale contention.

## 10. Order status audit-log implementation (audit branch)

The authoritative audit writer is the PostgreSQL trigger in `supabase/migrations/20261209050000_order_status_audit_log.sql`, not duplicate application-level inserts.

- On `INSERT` into `orders`, the trigger records both initial payment and fulfillment statuses (`old_value = NULL`).
- On updates, it records only fields whose status actually changed (`IS DISTINCT FROM`).
- The trigger writes to `order_status_log` in the same database transaction. If the audit insert fails, the order insert/update also fails.
- The trigger function uses an empty `search_path` and schema-qualified table references.

The application sets transaction-local `app.actor` context after authenticating the actor and before order writes:
- Online checkout and customer proof upload/cancellation: `member:<member UUID>`.
- Admin order status updates and offline store sales: `admin:<admin user UUID>`.

The context is set with PostgreSQL `set_config(..., true)`, so it is scoped to the current transaction and does not leak to pooled connections. Direct SQL/RPC writes that do not set this context are still audited, but their `changed_by` is NULL; those write paths should be updated to establish a trusted actor context where one is available.

Application code deliberately does not insert duplicate `order_status_log` rows. Status changes that do not actually change a value create no transition entry. The trigger also records initial status on new orders, including offline store transactions.

No Production migration or data change was applied. The trigger migration remains on the audit branch and must go through the reconciled migration and Preview validation process before any Production release.
