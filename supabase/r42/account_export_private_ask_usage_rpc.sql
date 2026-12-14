-- Service-role-only, owner-filtered reader for private Ask usage.
-- SECURITY INVOKER means the caller must already hold the narrow grants below.
-- The private schema is not exposed through the Supabase Data API.
CREATE OR REPLACE FUNCTION public.account_export_ask_usage_page_v1(
  p_user_id uuid,
  p_offset integer,
  p_limit integer
)
RETURNS TABLE (
  user_id uuid,
  usage_date date,
  prompts_used integer,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_user_id IS NULL
    OR p_offset IS NULL
    OR p_offset < 0
    OR p_limit IS NULL
    OR p_limit < 1
    OR p_limit > 250 THEN
    RAISE EXCEPTION 'Invalid account-export Ask-usage page parameters'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
    SELECT usage.user_id, usage.usage_date, usage.prompts_used, usage.updated_at
    FROM private.ask_usage_daily AS usage
    WHERE usage.user_id = p_user_id
    ORDER BY usage.user_id, usage.usage_date
    OFFSET p_offset
    LIMIT p_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.account_export_ask_usage_page_v1(uuid, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA private TO service_role;
GRANT SELECT ON TABLE private.ask_usage_daily TO service_role;
GRANT EXECUTE ON FUNCTION public.account_export_ask_usage_page_v1(uuid, integer, integer)
  TO service_role;

COMMENT ON FUNCTION public.account_export_ask_usage_page_v1(uuid, integer, integer) IS
  'Returns one bounded page of daily Ask usage for a server-verified owner. SECURITY INVOKER; executable only by service_role; private schema remains unexposed.';
