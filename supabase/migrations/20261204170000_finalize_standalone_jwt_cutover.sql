-- FINAL CUTOVER MIGRATION.
-- Apply only after the standalone-JWT application is deployed and verified.
-- This removes temporary Supabase Auth compatibility restored by migration 160000.

DROP POLICY IF EXISTS admin_all_banners ON public.banners;
DROP POLICY IF EXISTS admin_all_carts ON public.carts;
DROP POLICY IF EXISTS admin_all_config ON public.config;
DROP POLICY IF EXISTS admin_all_discounts ON public.discounts;
DROP POLICY IF EXISTS admin_all_members ON public.members;
DROP POLICY IF EXISTS admin_all_order_items ON public.order_items;
DROP POLICY IF EXISTS admin_all_orders ON public.orders;
DROP POLICY IF EXISTS admin_all_products ON public.products;
DROP POLICY IF EXISTS admin_all_stock_movements ON public.stock_movements;
DROP POLICY IF EXISTS admin_all_user_addresses ON public.user_addresses;
DROP POLICY IF EXISTS admin_all_users ON public.users;

DROP POLICY IF EXISTS "Admin can delete payment proofs" ON storage.objects;
DROP POLICY IF EXISTS "Admin can view payment proofs" ON storage.objects;
DROP POLICY IF EXISTS "Admin can upload payment proofs" ON storage.objects;
DROP POLICY IF EXISTS "Admin can delete product images" ON storage.objects;
DROP POLICY IF EXISTS "Admin can update product images" ON storage.objects;
DROP POLICY IF EXISTS "Admin can upload product images" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete banners" ON storage.objects;
DROP POLICY IF EXISTS "Admins can upload banners" ON storage.objects;

REVOKE ALL PRIVILEGES ON TABLE
  public.admin_credentials,
  public.admin_login_attempts,
  public.admin_sessions,
  public.carts,
  public.config,
  public.login_attempts,
  public.members,
  public.order_items,
  public.order_status_log,
  public.orders,
  public.sessions,
  public.stock_movements,
  public.user_addresses,
  public.users
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_admin_user()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_order(text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_order(text,text,text)
  TO service_role;
REVOKE ALL ON FUNCTION public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)
  TO service_role;
