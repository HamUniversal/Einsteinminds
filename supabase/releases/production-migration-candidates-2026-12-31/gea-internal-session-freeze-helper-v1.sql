-- Keep the request-time RLS predicate executable by authenticated sessions
-- without publishing a SECURITY DEFINER RPC in the exposed public schema.
-- This candidate is applied only to disposable local CI until separately approved.

CREATE SCHEMA IF NOT EXISTS gea_internal AUTHORIZATION postgres;
ALTER SCHEMA gea_internal OWNER TO postgres;

REVOKE ALL ON SCHEMA gea_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA gea_internal TO authenticated;

CREATE OR REPLACE FUNCTION gea_internal.gea_request_session_is_active_v1()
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

REVOKE ALL ON FUNCTION gea_internal.gea_request_session_is_active_v1()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION gea_internal.gea_request_session_is_active_v1()
  TO authenticated;

COMMENT ON FUNCTION gea_internal.gea_request_session_is_active_v1() IS
  'Internal restrictive RLS predicate. Not exposed through PostgREST. Returns true only while the verified JWT session_id exists in auth.sessions and the server-owned account closure hold is false.';

DO $drop_old_policies$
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
    v_table_count := v_table_count + 1;
  END LOOP;

  IF v_table_count = 0 THEN
    RAISE EXCEPTION 'No public RLS tables were found; refusing to move an empty session-freeze policy set.';
  END IF;
END;
$drop_old_policies$;

-- Drop only the exposed helper after every dependent restrictive policy is removed.
DROP FUNCTION public.gea_request_session_is_active_v1();

DO $create_new_policies$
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
      'CREATE POLICY %I ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING (gea_internal.gea_request_session_is_active_v1()) WITH CHECK (gea_internal.gea_request_session_is_active_v1())',
      'gea_active_auth_session_freeze_v1', v_table.schema_name, v_table.table_name
    );
    v_table_count := v_table_count + 1;
  END LOOP;

  IF v_table_count = 0 THEN
    RAISE EXCEPTION 'No public RLS tables received the internal session-freeze policy.';
  END IF;
END;
$create_new_policies$;

DO $verification$
DECLARE
  v_rls_table_count integer;
  v_guard_policy_count integer;
BEGIN
  IF to_regprocedure('public.gea_request_session_is_active_v1()') IS NOT NULL THEN
    RAISE EXCEPTION 'The exposed public RLS helper still exists.';
  END IF;
  IF has_schema_privilege('anon', 'gea_internal', 'USAGE')
    OR NOT has_schema_privilege('authenticated', 'gea_internal', 'USAGE') THEN
    RAISE EXCEPTION 'Internal helper schema privileges are incorrect.';
  END IF;
  IF has_function_privilege('anon', 'gea_internal.gea_request_session_is_active_v1()', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'gea_internal.gea_request_session_is_active_v1()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Internal helper function privileges are incorrect.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'gea_internal'
      AND p.proname = 'gea_request_session_is_active_v1'
      AND NOT (p.prosecdef AND p.provolatile = 's' AND p.proconfig @> ARRAY['search_path=""']::text[])
  ) THEN
    RAISE EXCEPTION 'Internal RLS helper must be STABLE SECURITY DEFINER with an empty search_path.';
  END IF;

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
    AND 'authenticated'::regrole = ANY (p.polroles)
    AND pg_catalog.position(
      'gea_internal.gea_request_session_is_active_v1'
      IN COALESCE(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') ||
         COALESCE(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '')
    ) > 0;

  IF v_rls_table_count <> v_guard_policy_count THEN
    RAISE EXCEPTION 'Internal RLS session-freeze policy coverage mismatch: % of % tables',
      v_guard_policy_count, v_rls_table_count;
  END IF;
END;
$verification$;

NOTIFY pgrst, 'reload schema';
