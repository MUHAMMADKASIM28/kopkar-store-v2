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

DO $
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
$;

-- If writing the audit row fails, the order update must roll back too.
CREATE SCHEMA audit_ci;

CREATE FUNCTION audit_ci.reject_order_audit_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $
BEGIN
  RAISE EXCEPTION 'Intentional audit failure for rollback test';
END;
$;

CREATE TRIGGER audit_ci_force_log_failure
BEFORE INSERT ON public.order_status_log
FOR EACH ROW
WHEN (NEW.order_no = 'AUDIT-CI-ORDER-STATUS')
EXECUTE FUNCTION audit_ci.reject_order_audit_insert();

DO $
BEGIN
  BEGIN
    UPDATE public.orders
    SET fulfillment_status = 'cancelled'
    WHERE order_no = 'AUDIT-CI-ORDER-STATUS';
    RAISE EXCEPTION 'Expected audit failure did not occur';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM = 'Expected audit failure did not occur' THEN
        RAISE;
      END IF;
  END;
END;
$;

DO $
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
$;

DROP TRIGGER audit_ci_force_log_failure ON public.order_status_log;
DROP SCHEMA audit_ci CASCADE;

ROLLBACK;
