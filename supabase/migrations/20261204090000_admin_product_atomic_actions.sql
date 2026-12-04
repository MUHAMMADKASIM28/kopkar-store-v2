-- Atomic product create/update/delete. Calls are restricted to service_role;
-- Next.js Server Actions must validate the active Admin session before invoking them.
CREATE OR REPLACE FUNCTION public.admin_save_product_atomic(
  p_product_id text,
  p_name text,
  p_brand text,
  p_category text,
  p_unit text,
  p_price integer,
  p_stock integer,
  p_image_url text,
  p_description text,
  p_is_active boolean,
  p_admin_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_old public.products%ROWTYPE;
  v_exists boolean := false;
  v_diff integer;
BEGIN
  IF coalesce(btrim(p_product_id), '') = ''
     OR coalesce(btrim(p_name), '') = ''
     OR coalesce(btrim(p_brand), '') = ''
     OR coalesce(btrim(p_category), '') = ''
     OR coalesce(btrim(p_unit), '') = ''
     OR p_price IS NULL OR p_price < 0
     OR p_stock IS NULL OR p_stock < 0
     OR p_is_active IS NULL THEN
    RAISE EXCEPTION 'Data produk tidak valid';
  END IF;

  SELECT * INTO v_old FROM public.products WHERE id = p_product_id FOR UPDATE;
  v_exists := FOUND;

  IF v_exists THEN
    v_diff := p_stock - v_old.stock;
    UPDATE public.products
       SET name = btrim(p_name), brand = btrim(p_brand),
           category = btrim(p_category), unit = btrim(p_unit),
           price = p_price, stock = p_stock,
           image_url = p_image_url, description = p_description,
           is_active = p_is_active, updated_at = now()
     WHERE id = p_product_id;

    IF v_diff <> 0 THEN
      INSERT INTO public.stock_movements(
        product_id, product_name, stock_before, type, qty_change,
        balance_after, note, user_email
      ) VALUES (
        p_product_id, btrim(p_name), v_old.stock,
        CASE WHEN v_diff > 0 THEN 'manual_in' ELSE 'manual_out' END,
        v_diff, p_stock, 'Koreksi/Restock Manual Admin',
        left(coalesce(p_admin_email, 'admin'), 254)
      );
    END IF;
  ELSE
    INSERT INTO public.products(
      id, name, brand, category, unit, price, stock, image_url,
      description, is_active, updated_at
    ) VALUES (
      p_product_id, btrim(p_name), btrim(p_brand), btrim(p_category),
      btrim(p_unit), p_price, p_stock, p_image_url,
      p_description, p_is_active, now()
    );

    IF p_stock > 0 THEN
      INSERT INTO public.stock_movements(
        product_id, product_name, stock_before, type, qty_change,
        balance_after, note, user_email
      ) VALUES (
        p_product_id, btrim(p_name), 0, 'manual_in', p_stock,
        p_stock, 'Produk Baru Ditambahkan',
        left(coalesce(p_admin_email, 'admin'), 254)
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('id', p_product_id, 'created', NOT v_exists);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_save_product_atomic(text,text,text,text,text,integer,integer,text,text,boolean,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_product_atomic(text,text,text,text,text,integer,integer,text,text,boolean,text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_product_atomic(p_product_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%ROWTYPE;
  v_has_orders boolean;
  v_image_path text;
BEGIN
  IF coalesce(btrim(p_product_id), '') = '' THEN
    RAISE EXCEPTION 'ID produk tidak valid';
  END IF;

  SELECT * INTO v_product
    FROM public.products
   WHERE id = p_product_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produk tidak ditemukan'; END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.order_items WHERE product_id = p_product_id
  ) OR EXISTS(
    SELECT 1 FROM public.stock_movements WHERE product_id = p_product_id
  ) INTO v_has_orders;

  IF v_has_orders THEN
    UPDATE public.products SET is_active = false, updated_at = now()
     WHERE id = p_product_id;
    RETURN jsonb_build_object('message', 'Produk pernah dibeli, otomatis dinonaktifkan.', 'deleted', false);
  END IF;

  IF v_product.image_url IS NOT NULL THEN
    v_image_path := substring(v_product.image_url from '/storage/v1/object/public/products/([^?]+)');
    IF v_image_path IS NOT NULL THEN
      v_image_path := replace(v_image_path, '%20', ' ');
    END IF;
  END IF;

  DELETE FROM public.products WHERE id = p_product_id;
  RETURN jsonb_build_object('message', 'Produk berhasil dihapus permanen.', 'deleted', true, 'image_path', v_image_path, 'image_url', v_product.image_url);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_product_atomic(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_product_atomic(text)
  TO service_role;
