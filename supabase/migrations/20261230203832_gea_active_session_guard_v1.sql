-- GEA request-time session revocation and account closure hold guard.
-- Supabase Auth session_id claim is checked against auth.sessions on every sensitive request.
-- A removed session or closure hold fails closed; no learner or account rows are seeded.

CREATE OR REPLACE FUNCTION public.gea_is_active_account_session_v1(
  p_user_id uuid,
  p_session_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    p_user_id IS NOT NULL
    AND p_session_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM auth.sessions AS s
      JOIN auth.users AS u ON u.id = s.user_id
      WHERE s.id = p_session_id
        AND s.user_id = p_user_id
        AND (s.not_after IS NULL OR s.not_after > pg_catalog.statement_timestamp())
        AND COALESCE(u.raw_app_meta_data ->> 'gea_account_closure_hold', 'false') <> 'true'
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION public.gea_is_active_account_session_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gea_is_active_account_session_v1(uuid, uuid)
  TO service_role;

COMMENT ON FUNCTION public.gea_is_active_account_session_v1(uuid, uuid) IS
  'Backend-only GEA gate. Returns true only while the JWT session_id exists in auth.sessions and the Auth account is not under a GEA closure hold. SECURITY DEFINER with an empty search_path; executable only by service_role.';