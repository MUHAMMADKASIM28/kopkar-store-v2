-- Record initial and subsequent payment/fulfillment status transitions.
CREATE SCHEMA IF NOT EXISTS private;

-- This migration is committed to the feature branch only; do not apply to Production
-- until reviewed and tested against the Preview database.

CREATE OR REPLACE FUNCTION private.log_order_status_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor text := nullif(current_setting('app.actor', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.order_status_log
      (order_no, field, old_value, new_value, changed_by, note)
    VALUES
      (NEW.order_no, 'payment_status', NULL, NEW.payment_status, v_actor, 'Status awal pesanan'),
      (NEW.order_no, 'fulfillment_status', NULL, NEW.fulfillment_status, v_actor, 'Status awal pesanan');
    RETURN NEW;
  END IF;

  IF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    INSERT INTO public.order_status_log
      (order_no, field, old_value, new_value, changed_by, note)
    VALUES
      (NEW.order_no, 'payment_status', OLD.payment_status, NEW.payment_status, v_actor, 'Perubahan status pembayaran');
  END IF;

  IF OLD.fulfillment_status IS DISTINCT FROM NEW.fulfillment_status THEN
    INSERT INTO public.order_status_log
      (order_no, field, old_value, new_value, changed_by, note)
    VALUES
      (NEW.order_no, 'fulfillment_status', OLD.fulfillment_status, NEW.fulfillment_status, v_actor, 'Perubahan status pesanan');
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.log_order_status_changes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_log_order_status_changes ON public.orders;

CREATE TRIGGER trg_log_order_status_changes
AFTER INSERT OR UPDATE OF payment_status, fulfillment_status
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.log_order_status_changes();
