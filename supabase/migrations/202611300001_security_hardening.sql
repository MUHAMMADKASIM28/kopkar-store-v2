-- Kopkar Store V2 security hardening
-- Review this migration before applying it to the production Supabase project.
-- Customer identity is resolved in Next.js from the HTTP-only customer_session cookie.
-- Only the server's service_role client may execute the SECURITY DEFINER transaction RPCs.

CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = auth.uid()
      AND role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin_user() TO authenticated;

-- Replace the previous policies that checked only whether a users row existed.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'banners',
    'carts',
    'config',
    'discounts',
    'members',
    'order_items',
    'orders',
    'products',
    'stock_movements',
    'user_addresses',
    'users'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'admin_all_' || table_name, table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_admin_user()) WITH CHECK (public.is_admin_user())',
      'admin_all_' || table_name,
      table_name
    );
  END LOOP;
END;
$$;

-- Customer sessions must never be readable or writable by browser roles.
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sessions FROM anon, authenticated;

-- The checkout RPC trusts p_member_id only because its only permitted caller
-- is the server-side service_role after validating the customer's session.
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
  v_subtotal integer := 0;
  v_stock_before integer;
  v_stock_after integer;
BEGIN
  IF p_member_id IS NULL THEN
    RAISE EXCEPTION 'Sesi anggota tidak valid';
  END IF;

  IF p_fulfillment_type NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'Metode pengiriman tidak valid';
  END IF;

  IF p_payment_method IS NULL OR btrim(p_payment_method) = '' THEN
    RAISE EXCEPTION 'Metode pembayaran wajib dipilih';
  END IF;

  IF p_fulfillment_type = 'delivery' AND coalesce(btrim(p_address), '') = '' THEN
    RAISE EXCEPTION 'Alamat pengiriman wajib diisi';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Daftar produk tidak valid';
  END IF;
  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Daftar produk tidak valid';
  END IF;

  -- Validate each item in separate steps so malformed quantities are never cast.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Item produk tidak valid';
    END IF;
    IF coalesce(v_item->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}

  -- Aggregate duplicate product IDs, then lock in stable order to avoid
  -- overselling and reduce deadlock risk for simultaneous checkouts.
  FOR v_line IN
    SELECT (item->>'id')::uuid AS product_id,
           sum((item->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY (item->>'id')::uuid
    ORDER BY (item->>'id')::uuid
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

    IF v_product.stock < v_line.qty THEN
      RAISE EXCEPTION 'Stok % tidak cukup', v_product.name;
    END IF;

    v_subtotal := v_subtotal + (v_product.price * v_line.qty);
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
    'pending', v_subtotal, v_subtotal,
    CASE WHEN p_fulfillment_type = 'delivery' THEN p_address ELSE '' END,
    nullif(left(coalesce(p_notes, ''), 1000), '')
  );

  FOR v_line IN
    SELECT (item->>'id')::uuid AS product_id,
           sum((item->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY (item->>'id')::uuid
    ORDER BY (item->>'id')::uuid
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
      v_product.price, v_line.qty, v_product.price * v_line.qty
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

  RETURN jsonb_build_object('order_no', v_order_no, 'total', v_subtotal);
END;
$function$;

REVOKE ALL ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  TO service_role;

-- Atomic cancellation: status transition, stock restoration and stock ledger
-- entries succeed or fail together. Repeated cancellation cannot restore stock twice.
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
      RAISE EXCEPTION 'Produk untuk pesanan % tidak ditemukan', p_order_no;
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
     SET fulfillment_status = 'cancelled'
   WHERE order_no = p_order_no
     AND member_id = p_member_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_customer_order(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order(text, uuid)
  TO service_role;
 THEN
      RAISE EXCEPTION 'ID produk tidak valid';
    END IF;
    IF coalesce(v_item->>'qty', '') !~ '^[0-9]+

  -- Aggregate duplicate product IDs, then lock in stable order to avoid
  -- overselling and reduce deadlock risk for simultaneous checkouts.
  FOR v_line IN
    SELECT (item->>'id')::uuid AS product_id,
           sum((item->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY (item->>'id')::uuid
    ORDER BY (item->>'id')::uuid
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

    IF v_product.stock < v_line.qty THEN
      RAISE EXCEPTION 'Stok % tidak cukup', v_product.name;
    END IF;

    v_subtotal := v_subtotal + (v_product.price * v_line.qty);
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
    'pending', v_subtotal, v_subtotal,
    CASE WHEN p_fulfillment_type = 'delivery' THEN p_address ELSE '' END,
    nullif(left(coalesce(p_notes, ''), 1000), '')
  );

  FOR v_line IN
    SELECT (item->>'id')::uuid AS product_id,
           sum((item->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY (item->>'id')::uuid
    ORDER BY (item->>'id')::uuid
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
      v_product.price, v_line.qty, v_product.price * v_line.qty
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

  RETURN jsonb_build_object('order_no', v_order_no, 'total', v_subtotal);
END;
$function$;

REVOKE ALL ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  TO service_role;

-- Atomic cancellation: status transition, stock restoration and stock ledger
-- entries succeed or fail together. Repeated cancellation cannot restore stock twice.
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
      RAISE EXCEPTION 'Produk untuk pesanan % tidak ditemukan', p_order_no;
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
     SET fulfillment_status = 'cancelled'
   WHERE order_no = p_order_no
     AND member_id = p_member_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_customer_order(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order(text, uuid)
  TO service_role;
 THEN
      RAISE EXCEPTION 'Jumlah produk tidak valid';
    END IF;
    IF (v_item->>'qty')::numeric < 1 OR (v_item->>'qty')::numeric > 1000 THEN
      RAISE EXCEPTION 'Jumlah produk tidak valid';
    END IF;
  END LOOP;

  -- Aggregate duplicate product IDs, then lock in stable order to avoid
  -- overselling and reduce deadlock risk for simultaneous checkouts.
  FOR v_line IN
    SELECT (item->>'id')::uuid AS product_id,
           sum((item->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY (item->>'id')::uuid
    ORDER BY (item->>'id')::uuid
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

    IF v_product.stock < v_line.qty THEN
      RAISE EXCEPTION 'Stok % tidak cukup', v_product.name;
    END IF;

    v_subtotal := v_subtotal + (v_product.price * v_line.qty);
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
    'pending', v_subtotal, v_subtotal,
    CASE WHEN p_fulfillment_type = 'delivery' THEN p_address ELSE '' END,
    nullif(left(coalesce(p_notes, ''), 1000), '')
  );

  FOR v_line IN
    SELECT (item->>'id')::uuid AS product_id,
           sum((item->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item
    GROUP BY (item->>'id')::uuid
    ORDER BY (item->>'id')::uuid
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
      v_product.price, v_line.qty, v_product.price * v_line.qty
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

  RETURN jsonb_build_object('order_no', v_order_no, 'total', v_subtotal);
END;
$function$;

REVOKE ALL ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_order(uuid, text, text, text, text, jsonb)
  TO service_role;

-- Atomic cancellation: status transition, stock restoration and stock ledger
-- entries succeed or fail together. Repeated cancellation cannot restore stock twice.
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
      RAISE EXCEPTION 'Produk untuk pesanan % tidak ditemukan', p_order_no;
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
     SET fulfillment_status = 'cancelled'
   WHERE order_no = p_order_no
     AND member_id = p_member_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_customer_order(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order(text, uuid)
  TO service_role;
