-- Offline store sales use the actual transaction date for historical discount eligibility.
-- Apply after 202612020002_offline_sale_discount_snapshots.sql.

BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS transaction_date date;

DROP FUNCTION IF EXISTS public.record_manual_sale_atomic(text, text, text, text, text, text, text, text, text, text, text, jsonb);

CREATE OR REPLACE FUNCTION public.record_manual_sale_atomic(
  p_order_no text,
  p_user_email text,
  p_user_name text,
  p_payment_method text,
  p_payment_status text,
  p_notes text,
  p_member_no text,
  p_sap text,
  p_nik text,
  p_discount_note text,
  p_admin_email text,
  p_items jsonb,
  p_transaction_date date
)
RETURNS TABLE(order_no text, total integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_total bigint := 0;
  v_subtotal bigint := 0;
  v_discount_total bigint := 0;
  v_item record;
  v_prod record;
  v_discount record;
  v_line_subtotal bigint;
  v_line_discount bigint;
  v_discounted_unit bigint;
  v_payment_status text;
  v_payment_method text;
  v_user_name text;
  v_member_no text;
  v_sap text;
  v_nik text;
  v_order_discount_id text;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Item penjualan kosong.';
  END IF;

  IF NULLIF(TRIM(p_order_no), '') IS NULL THEN
    RAISE EXCEPTION 'Nomor pesanan tidak valid.';
  END IF;

  v_payment_method := CASE p_payment_method
    WHEN 'cash' THEN 'tunai'
    WHEN 'credit' THEN 'kredit'
    ELSE p_payment_method
  END;

  IF v_payment_method NOT IN ('tunai', 'qris', 'kopocket', 'kredit') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak valid: %', v_payment_method;
  END IF;

  IF v_payment_method = 'kredit' THEN
    v_payment_status := 'unpaid';
    v_user_name := COALESCE(NULLIF(TRIM(p_user_name), ''), 'Karyawan Kredit');
    v_member_no := COALESCE(NULLIF(TRIM(p_member_no), ''), '-');
    v_sap := COALESCE(NULLIF(TRIM(p_sap), ''), '-');
    v_nik := COALESCE(NULLIF(TRIM(p_nik), ''), '-');
  ELSE
    v_payment_status := 'paid';
    v_user_name := 'Pelanggan Toko';
    v_member_no := '-';
    v_sap := '-';
    v_nik := '-';
  END IF;

  INSERT INTO public.orders (
    order_no, transaction_date, user_email, user_name, fulfillment_type,
    payment_method, payment_status, fulfillment_status,
    subtotal, discount_amount, discount_id, total,
    address, notes, member_no, sap, nik
  )
  VALUES (
    p_order_no,
    COALESCE(p_transaction_date, (now() AT TIME ZONE 'Asia/Makassar')::date),
    COALESCE(NULLIF(TRIM(p_user_email), ''), 'toko@offline.local'),
    v_user_name,
    'store',
    v_payment_method,
    v_payment_status,
    'completed',
    0,
    0,
    NULL,
    0,
    'Toko',
    p_notes,
    v_member_no,
    v_sap,
    v_nik
  );

  FOR v_item IN
    SELECT
      (x->>'product_id')::text AS product_id,
      (x->>'qty')::integer AS qty
    FROM jsonb_array_elements(p_items) AS x
  LOOP
    SELECT id, name, unit, stock, price
      INTO v_prod
      FROM public.products
     WHERE id = v_item.product_id
       AND is_active = true
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk % tidak ditemukan atau tidak aktif.', v_item.product_id;
    END IF;

    IF v_item.qty IS NULL OR v_item.qty <= 0 THEN
      RAISE EXCEPTION 'Jumlah produk tidak valid.';
    END IF;

    IF v_prod.price IS NULL OR v_prod.price < 0 THEN
      RAISE EXCEPTION 'Harga produk % tidak valid.', v_prod.name;
    END IF;

    IF v_prod.stock < v_item.qty THEN
      RAISE EXCEPTION 'Stok % tidak mencukupi (sisa %).', v_prod.name, v_prod.stock;
    END IF;

    v_discounted_unit := v_prod.price;
    SELECT d.id, d.name, d.type, d.value
      INTO v_discount
      FROM public.discounts AS d
     WHERE d.is_active = true
       AND (d.start_date IS NULL OR d.start_date <= COALESCE(p_transaction_date, (now() AT TIME ZONE 'Asia/Makassar')::date))
       AND (d.end_date IS NULL OR d.end_date >= COALESCE(p_transaction_date, (now() AT TIME ZONE 'Asia/Makassar')::date))
       AND (
         d.scope = 'all'
         OR (
           d.scope = 'selected_products'
           AND coalesce(d.product_ids, ARRAY[]::text[]) @> ARRAY[v_prod.id]::text[]
         )
       )
     ORDER BY d.created_at DESC, d.id DESC
     LIMIT 1;

    IF v_discount.id IS NOT NULL THEN
      IF v_discount.type = 'percent' THEN
        v_discounted_unit := greatest(
          0,
          round(v_prod.price::numeric * (100 - v_discount.value)::numeric / 100)::bigint
        );
      ELSIF v_discount.type = 'fixed' THEN
        v_discounted_unit := greatest(0, v_prod.price::bigint - v_discount.value::bigint);
      ELSE
        RAISE EXCEPTION 'Tipe diskon untuk produk % tidak valid.', v_prod.name;
      END IF;

      IF v_discounted_unit >= v_prod.price THEN
        v_discount := NULL;
        v_discounted_unit := v_prod.price;
      END IF;
    END IF;

    v_line_subtotal := v_prod.price::bigint * v_item.qty::bigint;
    v_line_discount := (v_prod.price::bigint - v_discounted_unit) * v_item.qty::bigint;

    v_subtotal := v_subtotal + v_line_subtotal;
    v_discount_total := v_discount_total + v_line_discount;

    IF v_subtotal > 2147483647 OR v_discount_total > 2147483647 THEN
      RAISE EXCEPTION 'Nilai transaksi melebihi batas yang diizinkan.';
    END IF;

    INSERT INTO public.order_items (
      order_no, product_id, product_name, unit, price, qty,
      subtotal, discount_id, discount_name, discount_amount
    )
    VALUES (
      p_order_no,
      v_prod.id,
      v_prod.name,
      v_prod.unit,
      v_prod.price,
      v_item.qty,
      v_line_subtotal::integer,
      v_discount.id,
      v_discount.name,
      v_line_discount::integer
    );

    UPDATE public.products
       SET stock = stock - v_item.qty,
           updated_at = NOW()
     WHERE id = v_prod.id;

    INSERT INTO public.stock_movements (
      product_id, product_name, stock_before, type,
      qty_change, balance_after, note, user_email
    )
    VALUES (
      v_prod.id,
      v_prod.name,
      v_prod.stock,
      'sale',
      -v_item.qty,
      v_prod.stock - v_item.qty,
      'Penjualan Toko ' || p_order_no,
      COALESCE(p_admin_email, 'admin')
    );
  END LOOP;

  v_total := v_subtotal - v_discount_total;

  SELECT CASE
           WHEN count(DISTINCT oi.discount_id) FILTER (WHERE oi.discount_id IS NOT NULL) = 1
           THEN max(oi.discount_id) FILTER (WHERE oi.discount_id IS NOT NULL)
           ELSE NULL
         END
    INTO v_order_discount_id
    FROM public.order_items AS oi
   WHERE oi.order_no = p_order_no;

  UPDATE public.orders
     SET subtotal = v_subtotal::integer,
         discount_amount = v_discount_total::integer,
         discount_id = v_order_discount_id,
         total = v_total::integer
   WHERE public.orders.order_no = p_order_no;

  order_no := p_order_no;
  total := v_total::integer;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_manual_sale_atomic(text, text, text, text, text, text, text, text, text, text, text, jsonb, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_manual_sale_atomic(text, text, text, text, text, text, text, text, text, text, text, jsonb, date) TO authenticated, service_role;

COMMIT;
