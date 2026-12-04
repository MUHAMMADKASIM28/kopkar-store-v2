-- Least-privilege cleanup for anonymous Data API access.
-- Customer data is accessed through authenticated server actions/service_role;
-- anon should not have direct table privileges on these private tables.
REVOKE ALL PRIVILEGES ON TABLE
  public.carts,
  public.config,
  public.members,
  public.order_items,
  public.orders,
  public.stock_movements,
  public.user_addresses
FROM anon;

-- Pin search_path on legacy helper functions flagged by Supabase Advisors.
-- is_admin() uses schema-qualified references and can safely use an empty path.
ALTER FUNCTION public.is_admin()
  SET search_path TO '';

-- Legacy create_new_order() uses unqualified public table names, so pin its
-- path explicitly while preserving its existing behavior.
ALTER FUNCTION public.create_new_order(
  text, text, text, text, text, text, text, text, text, jsonb
)
  SET search_path TO 'public', 'pg_temp';
