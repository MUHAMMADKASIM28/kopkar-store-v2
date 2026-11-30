-- Persist verified member identity on every order, regardless of payment method.
-- Identity is sourced from members using orders.member_id, never from browser input.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS member_no text,
  ADD COLUMN IF NOT EXISTS sap text,
  ADD COLUMN IF NOT EXISTS nik text;

CREATE OR REPLACE FUNCTION public.sync_order_member_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_member public.members%ROWTYPE;
BEGIN
  IF NEW.member_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT *
    INTO v_member
    FROM public.members
   WHERE id = NEW.member_id;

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

DROP TRIGGER IF EXISTS trg_sync_order_member_identity ON public.orders;

CREATE TRIGGER trg_sync_order_member_identity
BEFORE INSERT OR UPDATE OF member_id
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.sync_order_member_identity();

-- Safely backfill existing orders from their linked member records.
UPDATE public.orders AS o
   SET user_name = COALESCE(NULLIF(BTRIM(o.user_name), ''), m.nama),
       user_email = COALESCE(NULLIF(BTRIM(o.user_email), ''), m.email),
       member_no = COALESCE(NULLIF(BTRIM(o.member_no), ''), m.no_anggota),
       sap = COALESCE(NULLIF(BTRIM(o.sap), ''), m.sap),
       nik = COALESCE(NULLIF(BTRIM(o.nik), ''), m.nik)
  FROM public.members AS m
 WHERE o.member_id = m.id
   AND (
     NULLIF(BTRIM(o.user_name), '') IS NULL
     OR NULLIF(BTRIM(o.user_email), '') IS NULL
     OR NULLIF(BTRIM(o.member_no), '') IS NULL
     OR NULLIF(BTRIM(o.sap), '') IS NULL
     OR NULLIF(BTRIM(o.nik), '') IS NULL
   );
