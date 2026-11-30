-- Enforce Kopkar Store payment/fulfillment rules and atomic admin stock restoration.
-- Apply after 202611300001 and 202611300002. Do not rerun earlier migrations.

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

  IF v_order.fulfillment_status <> 'pending'
     OR v_order.payment_status <> 'unpaid' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Pesanan hanya dapat dibatalkan pelanggan saat masih menunggu dan belum dibayar'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.order_items
    WHERE order_no = p_order_no AND product_id IS NULL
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
    PERFORM 1
      FROM public.products
     WHERE id = v_line.product_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk % untuk pesanan % tidak ditemukan', v_line.product_id, p_order_no;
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


CREATE OR REPLACE FUNCTION public.admin_update_order(
  p_order_no text,
  p_fulfillment_status text DEFAULT NULL,
  p_payment_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_line record;
  v_stock_after integer;
  v_next_payment text;
  v_next_fulfillment text;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Akses admin diperlukan';
  END IF;

  IF coalesce(btrim(p_order_no), '') = '' THEN
    RAISE EXCEPTION 'Nomor pesanan tidak valid';
  END IF;

  IF p_fulfillment_status IS NULL AND p_payment_status IS NULL THEN
    RAISE EXCEPTION 'Tidak ada perubahan status';
  END IF;

  SELECT *
    INTO v_order
    FROM public.orders
   WHERE order_no = p_order_no
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pesanan tidak ditemukan';
  END IF;

  v_next_payment := coalesce(p_payment_status, v_order.payment_status);
  v_next_fulfillment := coalesce(p_fulfillment_status, v_order.fulfillment_status);

  IF p_payment_status IS NOT NULL THEN
    IF p_payment_status NOT IN ('paid', 'rejected') THEN
      RAISE EXCEPTION 'Perubahan status pembayaran tidak diizinkan';
    END IF;

    IF p_payment_status = 'paid' AND v_order.payment_status <> 'paid' THEN
      IF v_order.payment_method IN ('qris', 'kopocket') THEN
        IF v_order.payment_status <> 'pending_verification'
           OR coalesce(v_order.payment_proof_url, '') = '' THEN
          RAISE EXCEPTION 'QRIS/Kopocket hanya dapat dilunasi setelah bukti pembayaran diverifikasi';
        END IF;
      ELSIF v_order.payment_status NOT IN ('unpaid', 'cod_pending', 'rejected') THEN
        RAISE EXCEPTION 'Status pembayaran tidak dapat diubah menjadi lunas';
      END IF;
    ELSIF p_payment_status = 'rejected' THEN
      IF v_order.payment_method NOT IN ('qris', 'kopocket')
         OR v_order.payment_status <> 'pending_verification' THEN
        RAISE EXCEPTION 'Hanya bukti QRIS/Kopocket yang menunggu verifikasi dapat ditolak';
      END IF;
    END IF;
  END IF;

  IF p_fulfillment_status IS NOT NULL THEN
    IF p_fulfillment_status NOT IN ('processing', 'shipped', 'completed', 'cancelled') THEN
      RAISE EXCEPTION 'Status pesanan tidak valid';
    END IF;

    IF p_fulfillment_status = 'processing' THEN
      IF v_order.fulfillment_status <> 'pending' THEN
        RAISE EXCEPTION 'Pesanan tidak berada pada status menunggu';
      END IF;
      IF v_order.payment_method IN ('qris', 'kopocket') AND v_next_payment <> 'paid' THEN
        RAISE EXCEPTION 'QRIS/Kopocket harus diverifikasi lunas sebelum diproses';
      END IF;
    ELSIF p_fulfillment_status = 'shipped' THEN
      IF v_order.fulfillment_status <> 'processing' THEN
        RAISE EXCEPTION 'Pesanan harus diproses sebelum dikirim';
      END IF;
      IF v_order.payment_method IN ('qris', 'kopocket') AND v_next_payment <> 'paid' THEN
        RAISE EXCEPTION 'QRIS/Kopocket harus diverifikasi lunas sebelum dikirim';
      END IF;
    ELSIF p_fulfillment_status = 'completed' THEN
      IF v_order.fulfillment_status <> 'shipped' THEN
        RAISE EXCEPTION 'Pesanan harus dikirim atau siap diambil sebelum diselesaikan';
      END IF;
      -- Completion means the payment has been received, including COD and credit.
      v_next_payment := 'paid';
    ELSIF p_fulfillment_status = 'cancelled' THEN
      IF v_order.fulfillment_status NOT IN ('pending', 'processing') THEN
        RAISE EXCEPTION 'Pesanan yang sudah dikirim atau selesai tidak dapat dibatalkan';
      END IF;
      IF v_next_payment = 'paid' THEN
        RAISE EXCEPTION 'Pesanan lunas memerlukan proses pengembalian dana sebelum dibatalkan';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.order_items
        WHERE order_no = p_order_no AND product_id IS NULL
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
        PERFORM 1
          FROM public.products
         WHERE id = v_line.product_id
         FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Produk % untuk pesanan % tidak ditemukan', v_line.product_id, p_order_no;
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
          v_line.qty, v_stock_after, 'Pembatalan admin ' || p_order_no
        );
      END LOOP;
    END IF;
  END IF;

  UPDATE public.orders
     SET payment_status = v_next_payment,
         fulfillment_status = v_next_fulfillment,
         updated_at = now()
   WHERE order_no = p_order_no;

  RETURN jsonb_build_object(
    'success', true,
    'payment_status', v_next_payment,
    'fulfillment_status', v_next_fulfillment
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_order(text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_order(text, text, text)
  TO authenticated;
