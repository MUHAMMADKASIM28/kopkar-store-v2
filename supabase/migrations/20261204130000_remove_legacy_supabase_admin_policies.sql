-- Admin data and Storage access now goes exclusively through JWT-validated
-- Next.js Server Actions using service_role. Remove legacy Supabase Auth policies.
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

-- No app code or remaining RLS policy should need this legacy Supabase Auth helper.
REVOKE ALL ON FUNCTION public.is_admin_user()
  FROM PUBLIC, anon, authenticated, service_role;
