-- All customer/admin private records are accessed through authenticated
-- Next.js Server Actions with service_role, never directly from the Data API.
REVOKE ALL PRIVILEGES ON TABLE
  public.admin_credentials,
  public.admin_login_attempts,
  public.admin_sessions,
  public.carts,
  public.config,
  public.login_attempts,
  public.members,
  public.order_items,
  public.order_status_log,
  public.orders,
  public.sessions,
  public.stock_movements,
  public.user_addresses,
  public.users
FROM PUBLIC, anon, authenticated;
