-- The application now authenticates members through authenticate_member_with_rate_limit.
-- Keep the legacy RPC unavailable to public and signed-in clients.
REVOKE ALL ON FUNCTION public.verify_member_login(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_member_login(text, text, text)
  TO service_role;
