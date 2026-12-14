-- Account-export Ask-usage RPC ACL, scope, pagination and bounds test.
-- This script runs only against the disposable local Supabase CI database.
BEGIN;

DO $test$
DECLARE
  v_function regprocedure := 'public.account_export_ask_usage_page_v1(uuid,integer,integer)'::regprocedure;
  v_is_security_definer boolean;
  v_config text[];
BEGIN
  IF has_function_privilege('anon', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute the account-export Ask-usage RPC';
  END IF;
  IF has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can execute the account-export Ask-usage RPC';
  END IF;
  IF NOT has_function_privilege('service_role', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot execute the account-export Ask-usage RPC';
  END IF;
  IF NOT has_schema_privilege('service_role', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'service_role lacks private schema USAGE';
  END IF;
  IF NOT has_table_privilege('service_role', 'private.ask_usage_daily', 'SELECT') THEN
    RAISE EXCEPTION 'service_role lacks the required private table SELECT grant';
  END IF;
  IF has_schema_privilege('anon', 'private', 'USAGE')
    OR has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'A browser role has private schema USAGE';
  END IF;
  IF has_table_privilege('anon', 'private.ask_usage_daily', 'SELECT')
    OR has_table_privilege('authenticated', 'private.ask_usage_daily', 'SELECT') THEN
    RAISE EXCEPTION 'A browser role can directly read private Ask usage';
  END IF;

  SELECT p.prosecdef, p.proconfig
  INTO v_is_security_definer, v_config
  FROM pg_proc AS p
  WHERE p.oid = v_function;
  IF v_is_security_definer IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'The account-export RPC must remain SECURITY INVOKER';
  END IF;
  IF NOT (COALESCE(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'The account-export RPC must pin an empty search_path';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    CROSS JOIN LATERAL aclexplode(
      COALESCE(p.proacl, acldefault('f', p.proowner))
    ) AS acl
    WHERE p.oid = v_function
      AND acl.grantee = 0
      AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC can execute the account-export Ask-usage RPC';
  END IF;
END
$test$;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'ask-usage-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('b0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
   'ask-usage-other@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

INSERT INTO private.ask_usage_daily (user_id, usage_date, prompts_used, updated_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', '2026-12-12', 3, '2026-12-12T23:00:00Z'),
  ('a0000000-0000-4000-8000-000000000001', '2026-12-13', 7, '2026-12-13T23:00:00Z'),
  ('b0000000-0000-4000-8000-000000000002', '2026-12-13', 99, '2026-12-13T23:00:00Z');

SET LOCAL ROLE service_role;

DO $test$
DECLARE
  v_count bigint;
  v_only_owner boolean;
  v_second_day date;
  v_second_count integer;
BEGIN
  SELECT count(*), bool_and(page.user_id = 'a0000000-0000-4000-8000-000000000001'::uuid)
  INTO v_count, v_only_owner
  FROM public.account_export_ask_usage_page_v1(
    'a0000000-0000-4000-8000-000000000001'::uuid, 0, 250
  ) AS page;
  IF v_count <> 2 OR v_only_owner IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'The RPC did not return exactly the requested owner rows';
  END IF;

  SELECT page.usage_date, page.prompts_used
  INTO v_second_day, v_second_count
  FROM public.account_export_ask_usage_page_v1(
    'a0000000-0000-4000-8000-000000000001'::uuid, 1, 1
  ) AS page;
  IF v_second_day <> DATE '2026-12-13' OR v_second_count <> 7 THEN
    RAISE EXCEPTION 'The RPC offset/limit pagination is not stable';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.account_export_ask_usage_page_v1(
    'b0000000-0000-4000-8000-000000000002'::uuid, 0, 250
  );
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'The RPC did not isolate the requested second owner';
  END IF;

  BEGIN
    PERFORM *
    FROM public.account_export_ask_usage_page_v1(
      'a0000000-0000-4000-8000-000000000001'::uuid, 0, 251
    );
    RAISE EXCEPTION 'The RPC accepted a page larger than 250 rows';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;

  BEGIN
    PERFORM *
    FROM public.account_export_ask_usage_page_v1(
      'a0000000-0000-4000-8000-000000000001'::uuid, -1, 1
    );
    RAISE EXCEPTION 'The RPC accepted a negative offset';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;
END
$test$;

RESET ROLE;
ROLLBACK;

SELECT 'PASS: Ask-usage RPC is SECURITY INVOKER, service_role-only, owner-filtered, bounded and stable across pages.' AS result;
