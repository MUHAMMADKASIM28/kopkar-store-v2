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


-- A fulfillment-status transition must be audited with the current actor.
SELECT set_config('app.actor', 'admin:audit-ci-test', true);
UPDATE public.orders
SET fulfillment_status = 'processing'
WHERE order_no = 'AUDIT-CI-ORDER-STATUS';

DO $$
BEGIN
  IF (SELECT count(*) FROM public.order_status_log
      WHERE order_no = 'AUDIT-CI-ORDER-STATUS') <> 4 THEN
    RAISE EXCEPTION 'Expected fulfillment transition to add one audit row';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.order_status_log
    WHERE order_no = 'AUDIT-CI-ORDER-STATUS'
      AND field = 'fulfillment_status'
      AND old_value = 'pending'
      AND new_value = 'processing'
      AND changed_by = 'admin:audit-ci-test'
  ) THEN
    RAISE EXCEPTION 'Fulfillment transition or admin actor was not recorded';
  END IF;
END;
$$;

-- If writing the audit row fails, the order update must roll back too.
-- A temporary CHECK constraint rejects only the test transition.
ALTER TABLE public.order_status_log
ADD CONSTRAINT audit_ci_reject_cancelled_status
CHECK (
  NOT (
    order_no = 'AUDIT-CI-ORDER-STATUS'
    AND field = 'fulfillment_status'
    AND new_value = 'cancelled'
  )
);

DO $$
BEGIN
  BEGIN
    UPDATE public.orders
    SET fulfillment_status = 'cancelled'
    WHERE order_no = 'AUDIT-CI-ORDER-STATUS';
    RAISE EXCEPTION 'Expected audit failure did not occur';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END;
$$;

DO $$
BEGIN
  IF (SELECT fulfillment_status FROM public.orders
      WHERE order_no = 'AUDIT-CI-ORDER-STATUS') <> 'processing' THEN
    RAISE EXCEPTION 'Order update was not rolled back after audit failure';
  END IF;
  IF (SELECT count(*) FROM public.order_status_log
      WHERE order_no = 'AUDIT-CI-ORDER-STATUS') <> 4 THEN
    RAISE EXCEPTION 'Failed audit attempt left an unexpected audit row';
  END IF;
END;
$$;

ALTER TABLE public.order_status_log
DROP CONSTRAINT audit_ci_reject_cancelled_status;


-- Verified member identity must be copied from the database relation, not caller input.
INSERT INTO public.members (id, no_anggota, nama, email, sap, nik)
VALUES (
  '00000000-0000-4000-8000-000000000101',
  'AUDIT-CI-MEMBER',
  'Anggota Audit CI',
  'audit-ci@example.invalid',
  'SAP-AUDIT-CI',
  'NIK-AUDIT-CI'
);

INSERT INTO public.orders (
  order_no, member_id, user_name, user_email, member_no, sap, nik,
  fulfillment_type, payment_method, payment_status, fulfillment_status,
  subtotal, total
) VALUES (
  'AUDIT-CI-MEMBER-IDENTITY',
  '00000000-0000-4000-8000-000000000101',
  '   ', NULL, NULL, NULL, NULL,
  'pickup', 'qris', 'unpaid', 'pending', 0, 0
);

DO $identity$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE order_no = 'AUDIT-CI-MEMBER-IDENTITY'
      AND user_name = 'Anggota Audit CI'
      AND user_email = 'audit-ci@example.invalid'
      AND member_no = 'AUDIT-CI-MEMBER'
      AND sap = 'SAP-AUDIT-CI'
      AND nik = 'NIK-AUDIT-CI'
  ) THEN
    RAISE EXCEPTION 'Order member identity was not copied from the members table';
  END IF;
END;
$identity$;


-- Fresh-install checks must include all business constraints and pgcrypto.
DO $baseline$
DECLARE
  v_constraint_count integer;
  v_hash text;
BEGIN
  SELECT count(*) INTO v_constraint_count
    FROM pg_constraint
   WHERE conrelid IN (
     'public.products'::regclass,
     'public.discounts'::regclass,
     'public.orders'::regclass,
     'public.order_items'::regclass
   )
     AND conname IN (
       'products_price_nonnegative_check',
       'products_stock_nonnegative_check',
       'discounts_type_check',
       'discounts_value_check',
       'discounts_scope_check',
       'discounts_date_range_check',
       'orders_fulfillment_type_check',
       'orders_payment_method_check',
       'orders_payment_status_check',
       'orders_fulfillment_status_check',
       'orders_amounts_nonnegative_check',
       'order_items_amounts_check'
     );

  IF v_constraint_count <> 12 THEN
    RAISE EXCEPTION 'Expected 12 portable business constraints, found %', v_constraint_count;
  END IF;

  v_hash := extensions.crypt('ci-password-check', extensions.gen_salt('bf', 4));
  IF v_hash IS NULL OR extensions.crypt('ci-password-check', v_hash) <> v_hash THEN
    RAISE EXCEPTION 'pgcrypto bcrypt verification is not available';
  END IF;
END;
$baseline$;

ROLLBACK;
