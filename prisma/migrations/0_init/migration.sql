-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "role" TEXT NOT NULL DEFAULT 'admin',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_credentials" (
    "user_id" UUID NOT NULL,
    "password_hash" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_credentials_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "admin_login_attempts" (
    "id" BIGSERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "ip_address" INET,
    "success" BOOLEAN NOT NULL DEFAULT false,
    "attempted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "user_agent" TEXT,
    "auth_session_id" TEXT,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "banners" (
    "id" TEXT NOT NULL,
    "image_url" TEXT NOT NULL,
    "title" TEXT,
    "link" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "banners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carts" (
    "member_id" UUID NOT NULL,
    "cart_json" JSONB NOT NULL DEFAULT '{"items": []}',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("member_id")
);

-- CreateTable
CREATE TABLE "config" (
    "key" TEXT NOT NULL,
    "value" TEXT,

    CONSTRAINT "config_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "discounts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'all',
    "product_ids" text[],
    "start_date" DATE,
    "end_date" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempts" (
    "id" BIGSERIAL NOT NULL,
    "no_anggota" TEXT NOT NULL,
    "ip_address" INET,
    "success" BOOLEAN NOT NULL,
    "attempted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "no_anggota" TEXT NOT NULL,
    "sap" TEXT,
    "nik" TEXT,
    "nama" TEXT NOT NULL,
    "unit_kerja" TEXT,
    "email" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bulan_tahun_masuk" TEXT,

    CONSTRAINT "members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_no" TEXT NOT NULL,
    "product_id" TEXT,
    "product_name" TEXT NOT NULL,
    "unit" TEXT,
    "price" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "discount_id" TEXT,
    "discount_name" TEXT,
    "discount_amount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_no" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "changed_by" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "order_no" TEXT NOT NULL,
    "member_id" UUID,
    "user_email" TEXT,
    "user_name" TEXT,
    "fulfillment_type" TEXT NOT NULL,
    "payment_method" TEXT NOT NULL,
    "payment_status" TEXT NOT NULL DEFAULT 'unpaid',
    "fulfillment_status" TEXT NOT NULL DEFAULT 'pending',
    "subtotal" INTEGER NOT NULL,
    "discount_id" TEXT,
    "discount_amount" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "address" TEXT,
    "notes" TEXT,
    "payment_proof_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "member_no" TEXT,
    "sap" TEXT,
    "nik" TEXT,
    "transaction_date" DATE,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("order_no")
);

-- CreateTable
CREATE TABLE "products" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "category" TEXT,
    "unit" TEXT,
    "price" INTEGER NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "image_url" TEXT,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "token" TEXT NOT NULL,
    "member_id" UUID NOT NULL,
    "user_agent" TEXT,
    "ip_address" INET,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "last_activity" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("token")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" TEXT,
    "product_name" TEXT,
    "stock_before" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "qty_change" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "note" TEXT,
    "user_email" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_addresses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "member_id" UUID NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Rumah',
    "receiver_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "full_address" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "admin_login_attempts_ip_recent_idx" ON "admin_login_attempts"("ip_address", "attempted_at" DESC) WHERE (success = false AND ip_address IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_token_hash_key" ON "admin_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "admin_sessions_auth_session_id_idx" ON "admin_sessions"("auth_session_id") WHERE (auth_session_id IS NOT NULL);

-- CreateIndex
CREATE INDEX "idx_login_attempts" ON "login_attempts"("no_anggota", "attempted_at" DESC);

-- CreateIndex
CREATE INDEX "login_attempts_ip_failed_recent_idx" ON "login_attempts"("ip_address", "attempted_at" DESC) WHERE (success = false AND ip_address IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "members_no_anggota_key" ON "members"("no_anggota");

-- CreateIndex
CREATE UNIQUE INDEX "members_sap_key" ON "members"("sap");

-- CreateIndex
CREATE UNIQUE INDEX "members_nik_key" ON "members"("nik");

-- CreateIndex
CREATE INDEX "idx_members_nik" ON "members"("nik");

-- CreateIndex
CREATE INDEX "idx_members_no_anggota" ON "members"("no_anggota");

-- CreateIndex
CREATE INDEX "idx_order_items_order" ON "order_items"("order_no");

-- CreateIndex
CREATE INDEX "idx_order_items_product" ON "order_items"("product_id");

-- CreateIndex
CREATE INDEX "idx_status_log_order" ON "order_status_log"("order_no", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_orders_created" ON "orders"("created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_orders_discount_id" ON "orders"("discount_id");

-- CreateIndex
CREATE INDEX "idx_orders_member" ON "orders"("member_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_orders_status" ON "orders"("fulfillment_status", "payment_status");

-- CreateIndex
CREATE INDEX "idx_products_active" ON "products"("is_active");

-- CreateIndex
CREATE INDEX "idx_products_category" ON "products"("category") WHERE (is_active);

-- CreateIndex
CREATE INDEX "idx_sessions_expires" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "idx_sessions_member" ON "sessions"("member_id");

-- CreateIndex
CREATE INDEX "idx_stock_movements_product" ON "stock_movements"("product_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_user_addresses_member" ON "user_addresses"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_user_addresses_default" ON "user_addresses"("member_id") WHERE (is_default = true);

-- AddForeignKey
ALTER TABLE "admin_credentials" ADD CONSTRAINT "admin_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_no_fkey" FOREIGN KEY ("order_no") REFERENCES "orders"("order_no") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_status_log" ADD CONSTRAINT "order_status_log_order_no_fkey" FOREIGN KEY ("order_no") REFERENCES "orders"("order_no") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "discounts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "user_addresses" ADD CONSTRAINT "user_addresses_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Kopkar Store PostgreSQL 17 objects not expressible in Prisma Schema Language.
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
