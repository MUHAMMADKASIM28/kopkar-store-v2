-- TEMPORARY COMPATIBILITY: the production/default branch still uses Supabase Auth
-- and direct Admin table/Storage access. Keep its existing session-guarded RLS
-- working until the standalone-JWT application is deployed. Apply the matching
-- final cutover migration only after deployment.

GRANT EXECUTE ON FUNCTION public.is_admin_user() TO authenticated;

GRANT ALL PRIVILEGES ON TABLE
  public.admin_sessions,
  public.carts,
  public.config,
  public.discounts,
  public.members,
  public.order_items,
  public.orders,
  public.products,
  public.stock_movements,
  public.user_addresses,
  public.users
TO authenticated;

CREATE POLICY admin_all_banners ON public.banners
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_carts ON public.carts
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_config ON public.config
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_discounts ON public.discounts
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_members ON public.members
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_order_items ON public.order_items
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_orders ON public.orders
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_products ON public.products
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_stock_movements ON public.stock_movements
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_user_addresses ON public.user_addresses
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY admin_all_users ON public.users
  FOR ALL TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

CREATE POLICY "Admin can delete payment proofs" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'payment-proofs' AND public.is_admin_user());
CREATE POLICY "Admin can view payment proofs" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'payment-proofs' AND public.is_admin_user());
CREATE POLICY "Admin can upload payment proofs" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'payment-proofs' AND public.is_admin_user());
CREATE POLICY "Admin can delete product images" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'products' AND public.is_admin_user());
CREATE POLICY "Admin can update product images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'products' AND public.is_admin_user())
  WITH CHECK (bucket_id = 'products' AND public.is_admin_user());
CREATE POLICY "Admin can upload product images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'products' AND public.is_admin_user());
CREATE POLICY "Admins can delete banners" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'banners' AND public.is_admin_user());
CREATE POLICY "Admins can upload banners" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'banners' AND public.is_admin_user());

-- Keep both old authenticated Admin callers and new JWT Server Actions safe:
-- Supabase Auth callers must pass is_admin_user(); server-side service_role is trusted
-- only after the Server Action validates the standalone JWT and active DB session.
DO $$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef(
    'public.admin_update_order(text,text,text)'::regprocedure
  ) INTO v_definition;
  v_definition := regexp_replace(
    v_definition,
    E'BEGIN\\s*',
    E'BEGIN\n  IF auth.role() <> ''service_role'' AND NOT public.is_admin_user() THEN\n    RAISE EXCEPTION ''Akses admin diperlukan'';\n  END IF;\n\n',
    'i'
  );
  EXECUTE v_definition;

  SELECT pg_get_functiondef(
    'public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)'::regprocedure
  ) INTO v_definition;
  v_definition := regexp_replace(
    v_definition,
    E'BEGIN\\s*',
    E'BEGIN\n  IF auth.role() <> ''service_role'' AND NOT public.is_admin_user() THEN\n    RAISE EXCEPTION ''Akses admin diperlukan'';\n  END IF;\n\n',
    'i'
  );
  EXECUTE v_definition;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_order(text,text,text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_manual_sale_atomic(text,text,text,text,text,text,text,text,text,text,text,jsonb,date)
  TO authenticated, service_role;
