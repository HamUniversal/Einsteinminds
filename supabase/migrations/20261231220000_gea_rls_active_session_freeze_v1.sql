-- Request-time Auth session validity and account-closure hold enforced by RLS.
-- Applies a restrictive policy to every existing public RLS table for authenticated users.
-- No user records or account closure requests are inserted by this migration.

CREATE OR REPLACE FUNCTION public.gea_request_session_is_active_v1()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_session_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;
  BEGIN
    v_session_id := (auth.jwt() ->> 'session_id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    RETURN false;
  END;
  IF v_session_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM auth.sessions AS s
    JOIN auth.users AS u ON u.id = s.user_id
    WHERE s.id = v_session_id
      AND s.user_id = v_user_id
      AND (s.not_after IS NULL OR s.not_after > pg_catalog.statement_timestamp())
      AND COALESCE(u.raw_app_meta_data ->> 'gea_account_closure_hold', 'false') <> 'true'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.gea_request_session_is_active_v1() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gea_request_session_is_active_v1() TO authenticated;

COMMENT ON FUNCTION public.gea_request_session_is_active_v1() IS
  'Restrictive RLS predicate. Authenticated requests are allowed only while the JWT session_id exists in auth.sessions and the server-owned account closure hold is false.';

DO $migration$
DECLARE
  v_table record;
  v_table_count integer := 0;
BEGIN
  FOR v_table IN
    SELECT n.nspname AS schema_name, c.relname AS table_name
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity = true
    ORDER BY c.relname
  LOOP
    EXECUTE pg_catalog.format(
      'DROP POLICY IF EXISTS %I ON %I.%I',
      'gea_active_auth_session_freeze_v1', v_table.schema_name, v_table.table_name
    );
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.gea_request_session_is_active_v1()) WITH CHECK (public.gea_request_session_is_active_v1())',
      'gea_active_auth_session_freeze_v1', v_table.schema_name, v_table.table_name
    );
    v_table_count := v_table_count + 1;
  END LOOP;
  IF v_table_count = 0 THEN
    RAISE EXCEPTION 'No public RLS tables were found; refusing to install an empty session-freeze guard.';
  END IF;
END;
$migration$;

DO $verification$
DECLARE
  v_rls_table_count integer;
  v_guard_policy_count integer;
BEGIN
  SELECT count(*) INTO v_rls_table_count
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity = true;
  SELECT count(DISTINCT p.polrelid) INTO v_guard_policy_count
  FROM pg_catalog.pg_policy AS p
  JOIN pg_catalog.pg_class AS c ON c.oid = p.polrelid
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND p.polname = 'gea_active_auth_session_freeze_v1'
    AND p.polpermissive = false
    AND p.polcmd = '*'
    AND 'authenticated'::regrole = ANY (p.polroles);
  IF v_rls_table_count <> v_guard_policy_count THEN
    RAISE EXCEPTION 'RLS session-freeze policy coverage mismatch: % of % tables', v_guard_policy_count, v_rls_table_count;
  END IF;
END;
$verification$;