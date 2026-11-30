-- Fix checkout/cancellation RPCs for the actual schema:
-- products.id, order_items.product_id, and stock_movements.product_id are TEXT.
-- Apply this migration AFTER 202611300001_security_hardening.sql.
-- Do not rerun the earlier migration.

CREATE OR REPLACE FUNCTION public.checkout_order(
  p_member_id uuid,
  p_fulfillment_type text,
  p_payment_method text,
  p_address text,
  p_notes text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_order_no text;
  v_item jsonb;
  v_line record;
  v_product public.products%ROWTYPE;
  v_subtotal bigint := 0;
  v_stock_before integer;
  v_stock_after integer;
BEGIN
  IF p_member_id IS NULL THEN
    RAISE EXCEPTION 'Sesi anggota tidak valid';
  END IF;

  IF p_fulfillment_type IS NULL
     OR p_fulfillment_type NOT IN ('delivery', 'pickup', 'store') THEN
    RAISE EXCEPTION 'Metode pengiriman tidak valid';
  END IF;

  IF p_payment_method IS NULL
     OR p_payment_method NOT IN ('tunai', 'qris', 'kopocket', 'kredit') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak valid';
  END IF;

  IF p_fulfillment_type = 'delivery'
     AND coalesce(btrim(p_address), '') = '' THEN
    RAISE EXCEPTION 'Alamat pengiriman wajib diisi';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Daftar produk tidak valid';
  END IF;

  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Daftar produk tidak valid';
  END IF;

  -- Product IDs are TEXT (for example P007), not UUID.
  FOR v_item IN
    SELECT e.value
    FROM jsonb_array_elements(p_items) AS e(value)
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Item produk tidak valid';
    END IF;

    IF jsonb_typeof(v_item->'id') IS DISTINCT FROM 'string'
       OR coalesce(btrim(v_item->>'id'), '') = ''
       OR length(v_item->>'id') > 255 THEN
      RAISE EXCEPTION 'ID produk tidak valid';
    END IF;

    IF coalesce(v_item->>'qty', '') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Jumlah produk tidak valid';
    END IF;

    IF (v_item->>'qty')::numeric < 1
       OR (v_item->>'qty')::numeric > 1000 THEN
      RAISE EXCEPTION 'Jumlah produk tidak valid';
    END IF;
  END LOOP;

  -- Combine duplicate product IDs and lock product rows in a stable order.
  FOR v_line IN
    SELECT e.value->>'id' AS product_id,
           sum((e.value->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS e(value)
    GROUP BY e.value->>'id'
    ORDER BY e.value->>'id'
  LOOP
    SELECT *
      INTO v_product
      FROM public.products
     WHERE id = v_line.product_id
       AND is_active = true
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk % tidak ditemukan atau tidak aktif', v_line.product_id;
    END IF;

    IF v_product.price IS NULL OR v_product.price < 0 THEN
      RAISE EXCEPTION 'Harga produk % tidak valid', v_product.name;
    END IF;

    IF v_product.stock IS NULL OR v_product.stock < v_line.qty THEN
      RAISE EXCEPTION 'Stok % tidak cukup', v_product.name;
    END IF;

    v_subtotal := v_subtotal + (v_product.price::bigint * v_line.qty::bigint);

    IF v_subtotal > 2147483647 THEN
      RAISE EXCEPTION 'Total pesanan melebihi batas yang diizinkan';
    END IF;
  END LOOP;

  v_order_no := 'ORD-' ||
    to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  INSERT INTO public.orders(
    order_no, member_id, fulfillment_type, payment_method,
    payment_status, fulfillment_status, subtotal, total, address, notes
  )
  VALUES (
    v_order_no, p_member_id, p_fulfillment_type, p_payment_method,
    CASE WHEN p_payment_method = 'tunai' THEN 'cod_pending' ELSE 'unpaid' END,
    'pending', v_subtotal::integer, v_subtotal::integer,
    CASE WHEN p_fulfillment_type = 'delivery' THEN p_address ELSE '' END,
    nullif(left(coalesce(p_notes, ''), 1000), '')
  );

  -- The first pass already holds locks; repeat the deterministic aggregation
  -- to insert order lines and decrement stock atomically.
  FOR v_line IN
    SELECT e.value->>'id' AS product_id,
           sum((e.value->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS e(value)
    GROUP BY e.value->>'id'
    ORDER BY e.value->>'id'
  LOOP
    SELECT *
      INTO v_product
      FROM public.products
     WHERE id = v_line.product_id
       AND is_active = true
     FOR UPDATE;

    IF NOT FOUND OR v_product.stock < v_line.qty THEN
      RAISE EXCEPTION 'Stok produk berubah. Silakan ulangi checkout.';
    END IF;

    v_stock_before := v_product.stock;

    INSERT INTO public.order_items(
      order_no, product_id, product_name, unit, price, qty, subtotal
    )
    VALUES (
      v_order_no, v_product.id, v_product.name, v_product.unit,
      v_product.price, v_line.qty,
      (v_product.price::bigint * v_line.qty::bigint)::integer
    );

    UPDATE public.products
       SET stock = stock - v_line.qty
     WHERE id = v_product.id
     RETURNING stock INTO v_stock_after;

    INSERT INTO public.stock_movements(
      product_id, product_name, stock_before, type,
      qty_change, balance_after, note
    )
    VALUES (
      v_product.id, v_product.name, v_stock_before, 'sale',
      -v_line.qty, v_stock_after, 'Order ' || v_order_no
    );
  END LOOP;

  RETURN jsonb_build_object('order_no', v_order_no, 'total', v_subtotal::integer);
END;
$function$;

REVOKE ALL ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  TO service_role;


CREATE OR REPLACE FUNCTION public.cancel_customer_order(
  p_order_no text,
  p_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_line record;
  v_product public.products%ROWTYPE;
  v_stock_after integer;
BEGIN
  IF p_member_id IS NULL OR coalesce(btrim(p_order_no), '') = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Data pesanan tidak valid');
  END IF;

  SELECT *
    INTO v_order
    FROM public.orders
   WHERE order_no = p_order_no
     AND member_id = p_member_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Pesanan tidak ditemukan');
  END IF;

  IF v_order.fulfillment_status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Pesanan tidak dapat dibatalkan');
  END IF;

  -- A null product_id cannot be safely restocked; abort the whole transaction.
  IF EXISTS (
    SELECT 1
    FROM public.order_items
    WHERE order_no = p_order_no
      AND product_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Ada item pesanan tanpa ID produk; pembatalan dihentikan';
  END IF;

  FOR v_line IN
    SELECT product_id, max(product_name) AS product_name, sum(qty)::integer AS qty
      FROM public.order_items
     WHERE order_no = p_order_no
     GROUP BY product_id
     ORDER BY product_id
  LOOP
    SELECT *
      INTO v_product
      FROM public.products
     WHERE id = v_line.product_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk % untuk pesanan % tidak ditemukan', v_line.product_id, p_order_no;
    END IF;

    IF v_product.stock > 2147483647 - v_line.qty THEN
      RAISE EXCEPTION 'Stok produk % melebihi batas yang diizinkan', v_line.product_id;
    END IF;

    UPDATE public.products
       SET stock = stock + v_line.qty
     WHERE id = v_line.product_id
     RETURNING stock INTO v_stock_after;

    INSERT INTO public.stock_movements(
      product_id, product_name, stock_before, type,
      qty_change, balance_after, note
    )
    VALUES (
      v_line.product_id, v_line.product_name,
      v_stock_after - v_line.qty, 'cancel',
      v_line.qty, v_stock_after, 'Pembatalan ' || p_order_no
    );
  END LOOP;

  UPDATE public.orders
     SET fulfillment_status = 'cancelled',
         updated_at = now()
   WHERE order_no = p_order_no
     AND member_id = p_member_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_customer_order(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order(text, uuid)
  TO service_role;
