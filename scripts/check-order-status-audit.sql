BEGIN;

SELECT set_config('app.actor', 'member:audit-ci-test', true);

INSERT INTO public.orders (
  order_no, fulfillment_type, payment_method, payment_status,
  fulfillment_status, subtotal, total
) VALUES (
  'AUDIT-CI-ORDER-STATUS', 'pickup', 'qris', 'unpaid',
  'pending', 0, 0
);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.order_status_log
      WHERE order_no = 'AUDIT-CI-ORDER-STATUS') <> 2 THEN
    RAISE EXCEPTION 'Expected two initial status audit rows';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.order_status_log
    WHERE order_no = 'AUDIT-CI-ORDER-STATUS'
      AND changed_by IS DISTINCT FROM 'member:audit-ci-test'
  ) THEN
    RAISE EXCEPTION 'Initial audit actor was not preserved';
  END IF;
END;
$$;

UPDATE public.orders
SET payment_status = 'pending_verification'
WHERE order_no = 'AUDIT-CI-ORDER-STATUS';

DO $$
BEGIN
  IF (SELECT count(*) FROM public.order_status_log
      WHERE order_no = 'AUDIT-CI-ORDER-STATUS') <> 3 THEN
    RAISE EXCEPTION 'Expected exactly one additional status transition';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.order_status_log
    WHERE order_no = 'AUDIT-CI-ORDER-STATUS'
      AND field = 'payment_status'
      AND old_value = 'unpaid'
      AND new_value = 'pending_verification'
      AND changed_by = 'member:audit-ci-test'
  ) THEN
    RAISE EXCEPTION 'Payment status transition or actor was not recorded';
  END IF;
END;
$$;

-- A no-op update must not create a duplicate transition.
UPDATE public.orders
SET payment_status = 'pending_verification'
WHERE order_no = 'AUDIT-CI-ORDER-STATUS';

DO $$
BEGIN
  IF (SELECT count(*) FROM public.order_status_log
      WHERE order_no = 'AUDIT-CI-ORDER-STATUS') <> 3 THEN
    RAISE EXCEPTION 'No-op status update created a duplicate audit row';
  END IF;
END;
$$;

ROLLBACK;
