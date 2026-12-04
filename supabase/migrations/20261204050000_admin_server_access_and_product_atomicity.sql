BEGIN;

-- Centralize Admin product writes so stock changes and movement history commit atomically.
CREATE OR REPLACE FUNCTION public.admin_save_product(
  p_id text,
  p_name text,
  p_brand text,
  p_category text,
  p_unit text,
  p_price integer,
  p_stock integer,
  p_image_url text,
  p_description text,
  p_is_active boolean,
  p_user_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_product public.products%ROWTYPE;
  v_stock_before integer;
  v_stock_after integer;
  v_delta integer;
BEGIN
  IF p_id IS NULL OR p_id !~ '^P[A-Z0-9]{6}$' THEN
    RAISE EXCEPTION 'ID produk tidak valid';
  END IF;

  IF NULLIF(btrim(p_name), '') IS NULL OR length(p_name) > 200 THEN
    RAISE EXCEPTION 'Nama produk wajib diisi dan maksimal 200 karakter';
  END IF;
  IF length(coalesce(p_brand, '')) > 120
     OR length(coalesce(p_category, '')) > 100
     OR length(coalesce(p_unit, '')) > 50
     OR length(coalesce(p_description, '')) > 5000
     OR length(coalesce(p_image_url, '')) > 2048 THEN
    RAISE EXCEPTION 'Data produk melebihi batas panjang';
  END IF;
  IF p_price IS NULL OR p_price < 0 OR p_stock IS NULL OR p_stock < 0 THEN
    RAISE EXCEPTION 'Harga dan stok harus bernilai nol atau lebih';
  END IF;
  IF p_is_active IS NULL THEN
    RAISE EXCEPTION 'Status produk tidak valid';
  END IF;

  SELECT *
    INTO v_product
    FROM public.products
   WHERE id = p_id
   FOR UPDATE;

  IF FOUND THEN
    v_stock_before := v_product.stock;

    UPDATE public.products
       SET name = btrim(p_name),
           brand = coalesce(btrim(p_brand), ''),
           category = coalesce(btrim(p_category), ''),
           unit = coalesce(btrim(p_unit), ''),
           price = p_price,
           stock = p_stock,
           image_url = coalesce(p_image_url, ''),
           description = coalesce(p_description, ''),
           is_active = p_is_active,
           updated_at = now()
     WHERE id = p_id
     RETURNING stock INTO v_stock_after;

    v_delta := v_stock_after - v_stock_before;
    IF v_delta <> 0 THEN
      INSERT INTO public.stock_movements (
        product_id, product_name, stock_before, type,
        qty_change, balance_after, note, user_email
      )
      VALUES (
        p_id, btrim(p_name), v_stock_before,
        CASE WHEN v_delta > 0 THEN 'manual_in' ELSE 'manual_out' END,
        v_delta, v_stock_after, 'Koreksi/Restock Manual Admin',
        coalesce(nullif(btrim(p_user_email), ''), 'admin')
      );
    END IF;
  ELSE
    INSERT INTO public.products (
      id, name, brand, category, unit, price, stock,
      image_url, description, is_active, created_at, updated_at
    )
    VALUES (
      p_id, btrim(p_name), coalesce(btrim(p_brand), ''),
      coalesce(btrim(p_category), ''), coalesce(btrim(p_unit), ''),
      p_price, p_stock, coalesce(p_image_url, ''),
      coalesce(p_description, ''), p_is_active, now(), now()
    );

    IF p_stock > 0 THEN
      INSERT INTO public.stock_movements (
        product_id, product_name, stock_before, type,
        qty_change, balance_after, note, user_email
      )
      VALUES (
        p_id, btrim(p_name), 0, 'manual_in',
        p_stock, p_stock, 'Produk Baru Ditambahkan',
        coalesce(nullif(btrim(p_user_email), ''), 'admin')
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('success', true, 'product_id', p_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_save_product(
  text, text, text, text, text, integer, integer, text, text, boolean, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_product(
  text, text, text, text, text, integer, integer, text, text, boolean, text
) TO service_role;

-- Browser clients must never write business records directly.
REVOKE ALL PRIVILEGES ON TABLE
  public.admin_sessions,
  public.carts,
  public.config,
  public.discounts,
  public.login_attempts,
  public.members,
  public.order_items,
  public.order_status_log,
  public.orders,
  public.sessions,
  public.stock_movements,
  public.user_addresses,
  public.users
FROM anon, authenticated;

-- Only the public catalog tables remain readable by the browser.
REVOKE ALL PRIVILEGES ON TABLE public.products, public.banners
FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.discounts
FROM anon, authenticated;

GRANT SELECT ON TABLE public.products, public.banners, public.discounts TO anon;

-- Public images can be downloaded, but browser-side storage writes are disabled.
REVOKE INSERT, UPDATE, DELETE ON TABLE storage.objects FROM anon, authenticated;
GRANT SELECT ON TABLE storage.objects TO anon, authenticated;

UPDATE storage.buckets
   SET file_size_limit = 3145728,
       allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
 WHERE id IN ('products', 'banners');

-- Remove obsolete helper entry points from the exposed API roles.
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_new_order(
  text, text, text, text, text, text, text, text, text, jsonb
) FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION public.is_admin() SET search_path = '';

COMMIT;
