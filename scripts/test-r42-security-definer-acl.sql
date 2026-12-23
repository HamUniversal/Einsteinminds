-- R42 SECURITY DEFINER function ACL and future-default regression test.
-- Run only against the disposable local Supabase database created by CI.

DO $test$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT unnest(ARRAY[
      'public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)'::regprocedure,
      'public.delete_learning_record(uuid,uuid)'::regprocedure,
      'public.consume_ask_quota(uuid,date,integer)'::regprocedure,
      'public.issue_learning_assessment(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid)'::regprocedure
    ])
  LOOP
    IF has_function_privilege('anon', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute %; owner=%; ACL=%', fn, pg_get_userbyid((SELECT p.proowner FROM pg_proc p WHERE p.oid = fn)), (SELECT COALESCE(p.proacl, acldefault('f', p.proowner))::text FROM pg_proc p WHERE p.oid = fn);
    END IF;
    IF has_function_privilege('authenticated', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated can execute %; owner=%; ACL=%', fn, pg_get_userbyid((SELECT p.proowner FROM pg_proc p WHERE p.oid = fn)), (SELECT COALESCE(p.proacl, acldefault('f', p.proowner))::text FROM pg_proc p WHERE p.oid = fn);
    END IF;
    IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role cannot execute %', fn;
    END IF;
    IF EXISTS (
      SELECT 1
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(
        COALESCE(p.proacl, acldefault('f', p.proowner))
      ) acl
      WHERE p.oid = fn
        AND acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    ) THEN
      RAISE EXCEPTION 'PUBLIC can execute %', fn;
    END IF;
  END LOOP;
END
$test$;

-- Prove the default ACL is safe for a function created after the migration.
-- Roll the probe back so the test leaves no database object behind.
BEGIN;

CREATE FUNCTION public.r42_default_function_acl_probe()
RETURNS integer
LANGUAGE sql
AS $probe$
  SELECT 1;
$probe$;

DO $test$
DECLARE
  fn regprocedure := 'public.r42_default_function_acl_probe()'::regprocedure;
BEGIN
  IF has_function_privilege('anon', fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'anon received default EXECUTE on a new public function';
  END IF;
  IF has_function_privilege('authenticated', fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated received default EXECUTE on a new public function';
  END IF;
  IF has_function_privilege('service_role', fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role received default EXECUTE on a new public function';
  END IF;
  IF NOT has_function_privilege('postgres', fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'function owner lost EXECUTE on a new public function';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(
      COALESCE(p.proacl, acldefault('f', p.proowner))
    ) acl
    WHERE p.oid = fn
      AND acl.grantee = 0
      AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC received default EXECUTE on a new public function';
  END IF;
END
$test$;

ROLLBACK;

SELECT 'PASS: backend-only R42 RPC grants and future function defaults are restricted.' AS result;
