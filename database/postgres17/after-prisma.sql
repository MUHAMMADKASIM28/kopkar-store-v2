-- PostgreSQL 17 extension used by the standalone admin password verifier.
-- Keep it schema-qualified; runtime credentials must never be exposed to browsers.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Prisma models describe columns and relations, but these business invariants
-- are intentionally kept explicit in SQL so they survive fresh provisioning.
DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_price_nonnegative_check' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_price_nonnegative_check CHECK (price >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_stock_nonnegative_check' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_stock_nonnegative_check CHECK (stock >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'discounts_type_check' AND conrelid = 'public.discounts'::regclass) THEN
    ALTER TABLE public.discounts ADD CONSTRAINT discounts_type_check CHECK (type IN ('percent', 'fixed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'discounts_value_check' AND conrelid = 'public.discounts'::regclass) THEN
    ALTER TABLE public.discounts ADD CONSTRAINT discounts_value_check CHECK (value > 0 AND (type <> 'percent' OR value <= 100));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'discounts_scope_check' AND conrelid = 'public.discounts'::regclass) THEN
    ALTER TABLE public.discounts ADD CONSTRAINT discounts_scope_check CHECK (scope IN ('all', 'selected_products'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'discounts_date_range_check' AND conrelid = 'public.discounts'::regclass) THEN
    ALTER TABLE public.discounts ADD CONSTRAINT discounts_date_range_check CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_fulfillment_type_check' AND conrelid = 'public.orders'::regclass) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_fulfillment_type_check CHECK (fulfillment_type IN ('delivery', 'pickup', 'store'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_payment_method_check' AND conrelid = 'public.orders'::regclass) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IN ('tunai', 'qris', 'kopocket', 'kredit'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_payment_status_check' AND conrelid = 'public.orders'::regclass) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('unpaid', 'cod_pending', 'pending_verification', 'paid', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_fulfillment_status_check' AND conrelid = 'public.orders'::regclass) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_fulfillment_status_check CHECK (fulfillment_status IN ('pending', 'processing', 'shipped', 'completed', 'cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_amounts_nonnegative_check' AND conrelid = 'public.orders'::regclass) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_amounts_nonnegative_check CHECK (subtotal >= 0 AND discount_amount >= 0 AND total >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_amounts_check' AND conrelid = 'public.order_items'::regclass) THEN
    ALTER TABLE public.order_items ADD CONSTRAINT order_items_amounts_check CHECK (price >= 0 AND qty > 0 AND subtotal >= 0 AND discount_amount >= 0);
  END IF;
END;
$constraints$;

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
