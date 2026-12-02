-- Standardize online order numbers as ORD-ON-YYMMDD-NNNN.
-- Existing order numbers are intentionally left unchanged.
-- The daily sequence is allocated under a transaction-scoped advisory lock.

CREATE OR REPLACE FUNCTION public.checkout_order(p_member_id uuid, p_fulfillment_type text, p_payment_method text, p_address text, p_notes text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order_no text;
  v_order_prefix text;
  v_order_seq integer;
  v_item jsonb;
  v_line record;
  v_product public.products%ROWTYPE;
  v_discount_id text;
  v_discount_name text;
  v_discount_type text;
  v_discount_value integer;
  v_discounted_unit bigint;
  v_line_subtotal bigint;
  v_line_discount bigint;
  v_subtotal bigint := 0;
  v_discount_total bigint := 0;
  v_total bigint := 0;
  v_order_discount_id text;
  v_calculated_items jsonb := '[]'::jsonb;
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

  -- Validate all client-supplied identifiers and quantities. Prices and discounts
  -- are deliberately ignored; they are recalculated from database records below.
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

  -- Lock product rows in a stable order, calculate the latest applicable
  -- promotion for each product, and snapshot all calculated values.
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

    v_discount_id := NULL;
    v_discount_name := NULL;
    v_discount_type := NULL;
    v_discount_value := NULL;
    v_discounted_unit := v_product.price;

    SELECT d.id, d.name, d.type, d.value
      INTO v_discount_id, v_discount_name, v_discount_type, v_discount_value
      FROM public.discounts AS d
     WHERE d.is_active = true
       AND (d.start_date IS NULL OR d.start_date <= (now() AT TIME ZONE 'Asia/Makassar')::date)
       AND (d.end_date IS NULL OR d.end_date >= (now() AT TIME ZONE 'Asia/Makassar')::date)
       AND (
         d.scope = 'all'
         OR (
           d.scope = 'selected_products'
           AND coalesce(d.product_ids, ARRAY[]::text[]) @> ARRAY[v_product.id]::text[]
         )
       )
     ORDER BY d.created_at DESC, d.id DESC
     LIMIT 1;

    IF v_discount_id IS NOT NULL THEN
      IF v_discount_type = 'percent' THEN
        v_discounted_unit := greatest(
          0,
          round(v_product.price::numeric * (100 - v_discount_value)::numeric / 100)::bigint
        );
      ELSIF v_discount_type = 'fixed' THEN
        v_discounted_unit := greatest(0, v_product.price::bigint - v_discount_value::bigint);
      ELSE
        RAISE EXCEPTION 'Tipe diskon untuk produk % tidak valid', v_product.name;
      END IF;

      -- Only snapshot a promotion when it actually reduces the product price.
      IF v_discounted_unit >= v_product.price THEN
        v_discount_id := NULL;
        v_discount_name := NULL;
        v_discounted_unit := v_product.price;
      END IF;
    END IF;

    v_line_subtotal := v_product.price::bigint * v_line.qty::bigint;
    v_line_discount := (v_product.price::bigint - v_discounted_unit) * v_line.qty::bigint;

    v_subtotal := v_subtotal + v_line_subtotal;
    v_discount_total := v_discount_total + v_line_discount;

    IF v_subtotal > 2147483647 OR v_discount_total > 2147483647 THEN
      RAISE EXCEPTION 'Nilai pesanan melebihi batas yang diizinkan';
    END IF;

    v_calculated_items := v_calculated_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'unit', v_product.unit,
        'price', v_product.price,
        'qty', v_line.qty,
        'subtotal', v_line_subtotal,
        'discount_id', v_discount_id,
        'discount_name', v_discount_name,
        'discount_amount', v_line_discount
      )
    );
  END LOOP;

  v_total := v_subtotal - v_discount_total;

  IF v_total < 0 OR v_total > 2147483647 THEN
    RAISE EXCEPTION 'Total pesanan tidak valid';
  END IF;

  SELECT CASE
           WHEN count(DISTINCT x.discount_id) FILTER (WHERE x.discount_id IS NOT NULL) = 1
           THEN max(x.discount_id) FILTER (WHERE x.discount_id IS NOT NULL)
           ELSE NULL
         END
    INTO v_order_discount_id
    FROM jsonb_to_recordset(v_calculated_items) AS x(
      discount_id text
    );

  -- Online order number: ORD-ON-YYMMDD-NNNN (Makassar local date).
  v_order_prefix := 'ORD-ON-' ||
    to_char(clock_timestamp() AT TIME ZONE 'Asia/Makassar', 'YYMMDD') || '-';

  -- Serialize sequence allocation for this date to prevent duplicate numbers.
  PERFORM pg_advisory_xact_lock(hashtext(v_order_prefix)::bigint);

  SELECT COALESCE(
    MAX(SUBSTRING(order_no FROM LENGTH(v_order_prefix) + 1 FOR 4)::integer),
    0
  ) + 1
    INTO v_order_seq
    FROM public.orders
   WHERE order_no ~ ('^' || v_order_prefix || '[0-9]{4}

  INSERT INTO public.orders(
    order_no, member_id, fulfillment_type, payment_method,
    payment_status, fulfillment_status, subtotal,
    discount_id, discount_amount, total, address, notes
  )
  VALUES (
    v_order_no, p_member_id, p_fulfillment_type, p_payment_method,
    'unpaid', 'pending', v_subtotal::integer,
    v_order_discount_id, v_discount_total::integer, v_total::integer,
    CASE WHEN p_fulfillment_type = 'delivery' THEN p_address ELSE '' END,
    nullif(left(coalesce(p_notes, ''), 1000), '')
  );

  -- Insert the immutable line snapshots and decrement stock atomically.
  FOR v_line IN
    SELECT *
      FROM jsonb_to_recordset(v_calculated_items) AS x(
        product_id text,
        product_name text,
        unit text,
        price integer,
        qty integer,
        subtotal bigint,
        discount_id text,
        discount_name text,
        discount_amount bigint
      )
     ORDER BY product_id
  LOOP
    SELECT stock
      INTO v_stock_before
      FROM public.products
     WHERE id = v_line.product_id
       AND is_active = true
     FOR UPDATE;

    IF NOT FOUND OR v_stock_before < v_line.qty THEN
      RAISE EXCEPTION 'Stok produk berubah. Silakan ulangi checkout.';
    END IF;

    INSERT INTO public.order_items(
      order_no, product_id, product_name, unit, price, qty,
      subtotal, discount_id, discount_name, discount_amount
    )
    VALUES (
      v_order_no, v_line.product_id, v_line.product_name, v_line.unit,
      v_line.price, v_line.qty, v_line.subtotal::integer,
      v_line.discount_id, v_line.discount_name, v_line.discount_amount::integer
    );

    UPDATE public.products
       SET stock = stock - v_line.qty
     WHERE id = v_line.product_id
     RETURNING stock INTO v_stock_after;

    INSERT INTO public.stock_movements(
      product_id, product_name, stock_before, type,
      qty_change, balance_after, note
    )
    VALUES (
      v_line.product_id, v_line.product_name, v_stock_before, 'sale',
      -v_line.qty, v_stock_after, 'Order ' || v_order_no
    );
  END LOOP;

  RETURN jsonb_build_object(
    'order_no', v_order_no,
    'subtotal', v_subtotal::integer,
    'discount_amount', v_discount_total::integer,
    'total', v_total::integer
  );
END;
$function$);

  IF v_order_seq > 9999 THEN
    RAISE EXCEPTION 'Nomor pesanan online hari ini sudah mencapai batas.';
  END IF;

  v_order_no := v_order_prefix || LPAD(v_order_seq::text, 4, '0');

  INSERT INTO public.orders(
    order_no, member_id, fulfillment_type, payment_method,
    payment_status, fulfillment_status, subtotal,
    discount_id, discount_amount, total, address, notes
  )
  VALUES (
    v_order_no, p_member_id, p_fulfillment_type, p_payment_method,
    'unpaid', 'pending', v_subtotal::integer,
    v_order_discount_id, v_discount_total::integer, v_total::integer,
    CASE WHEN p_fulfillment_type = 'delivery' THEN p_address ELSE '' END,
    nullif(left(coalesce(p_notes, ''), 1000), '')
  );

  -- Insert the immutable line snapshots and decrement stock atomically.
  FOR v_line IN
    SELECT *
      FROM jsonb_to_recordset(v_calculated_items) AS x(
        product_id text,
        product_name text,
        unit text,
        price integer,
        qty integer,
        subtotal bigint,
        discount_id text,
        discount_name text,
        discount_amount bigint
      )
     ORDER BY product_id
  LOOP
    SELECT stock
      INTO v_stock_before
      FROM public.products
     WHERE id = v_line.product_id
       AND is_active = true
     FOR UPDATE;

    IF NOT FOUND OR v_stock_before < v_line.qty THEN
      RAISE EXCEPTION 'Stok produk berubah. Silakan ulangi checkout.';
    END IF;

    INSERT INTO public.order_items(
      order_no, product_id, product_name, unit, price, qty,
      subtotal, discount_id, discount_name, discount_amount
    )
    VALUES (
      v_order_no, v_line.product_id, v_line.product_name, v_line.unit,
      v_line.price, v_line.qty, v_line.subtotal::integer,
      v_line.discount_id, v_line.discount_name, v_line.discount_amount::integer
    );

    UPDATE public.products
       SET stock = stock - v_line.qty
     WHERE id = v_line.product_id
     RETURNING stock INTO v_stock_after;

    INSERT INTO public.stock_movements(
      product_id, product_name, stock_before, type,
      qty_change, balance_after, note
    )
    VALUES (
      v_line.product_id, v_line.product_name, v_stock_before, 'sale',
      -v_line.qty, v_stock_after, 'Order ' || v_order_no
    );
  END LOOP;

  RETURN jsonb_build_object(
    'order_no', v_order_no,
    'subtotal', v_subtotal::integer,
    'discount_amount', v_discount_total::integer,
    'total', v_total::integer
  );
END;
$function$
