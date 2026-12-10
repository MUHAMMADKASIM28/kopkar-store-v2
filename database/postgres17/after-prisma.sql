-- Portable PostgreSQL 17 objects required after Prisma creates the application schema.
-- Safe for a fresh, empty database. Never run against a production database as a
-- substitute for a reviewed migration.

CREATE SCHEMA IF NOT EXISTS private;

-- Snapshot verified member identity onto orders. This deliberately reads from
-- members using orders.member_id; it never trusts identity values from a browser.
CREATE OR REPLACE FUNCTION private.sync_order_member_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_member record;
BEGIN
  IF NEW.member_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT m.nama, m.email, m.no_anggota, m.sap, m.nik
    INTO v_member
    FROM public.members AS m
   WHERE m.id = NEW.member_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data anggota untuk pesanan tidak ditemukan';
  END IF;

  NEW.user_name := COALESCE(NULLIF(BTRIM(NEW.user_name), ''), v_member.nama);
  NEW.user_email := COALESCE(NULLIF(BTRIM(NEW.user_email), ''), v_member.email);
  NEW.member_no := COALESCE(NULLIF(BTRIM(NEW.member_no), ''), v_member.no_anggota);
  NEW.sap := COALESCE(NULLIF(BTRIM(NEW.sap), ''), v_member.sap);
  NEW.nik := COALESCE(NULLIF(BTRIM(NEW.nik), ''), v_member.nik);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.sync_order_member_identity() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_sync_order_member_identity ON public.orders;
CREATE TRIGGER trg_sync_order_member_identity
BEFORE INSERT OR UPDATE OF member_id
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.sync_order_member_identity();

-- Append-only history for payment and fulfillment status transitions.
CREATE OR REPLACE FUNCTION private.log_order_status_changes()
RETURNS trigger
LANGUAGE plpgsql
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

REVOKE ALL ON FUNCTION private.log_order_status_changes() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_log_order_status_changes ON public.orders;
CREATE TRIGGER trg_log_order_status_changes
AFTER INSERT OR UPDATE OF payment_status, fulfillment_status
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.log_order_status_changes();
