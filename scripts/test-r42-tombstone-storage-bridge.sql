-- R42 tombstone storage bridge ACL / negative-path regression checks.
DO $test$
DECLARE
  v_context regprocedure := 'public.get_account_closure_tombstone_context_v1(text)'::regprocedure;
  v_record regprocedure := 'public.record_account_closure_tombstone_sidecar_v1(text,text,text,text,text,text,text,text,timestamptz,text)'::regprocedure;
  v_payload regprocedure := 'public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)'::regprocedure;
  v_complete regprocedure := 'public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)'::regprocedure;
BEGIN
  IF has_function_privilege('anon', v_context, 'EXECUTE')
    OR has_function_privilege('authenticated', v_context, 'EXECUTE')
    OR NOT has_function_privilege('service_role', v_context, 'EXECUTE') THEN
    RAISE EXCEPTION 'tombstone context RPC privilege boundary failed';
  END IF;
  IF has_function_privilege('anon', v_record, 'EXECUTE')
    OR has_function_privilege('authenticated', v_record, 'EXECUTE')
    OR NOT has_function_privilege('service_role', v_record, 'EXECUTE') THEN
    RAISE EXCEPTION 'tombstone receipt RPC privilege boundary failed';
  END IF;
  IF has_function_privilege('anon', v_payload, 'EXECUTE')
    OR has_function_privilege('authenticated', v_payload, 'EXECUTE')
    OR NOT has_function_privilege('service_role', v_payload, 'EXECUTE') THEN
    RAISE EXCEPTION 'tombstone payload RPC privilege boundary failed';
  END IF;
  IF has_function_privilege('anon', v_complete, 'EXECUTE')
    OR has_function_privilege('authenticated', v_complete, 'EXECUTE')
    OR NOT has_function_privilege('service_role', v_complete, 'EXECUTE') THEN
    RAISE EXCEPTION 'atomic tombstone completion RPC privilege boundary failed';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = v_context)
    OR (SELECT prosecdef FROM pg_proc WHERE oid = v_record)
    OR (SELECT prosecdef FROM pg_proc WHERE oid = v_payload)
    OR (SELECT prosecdef FROM pg_proc WHERE oid = v_complete) THEN
    RAISE EXCEPTION 'tombstone RPCs must remain SECURITY INVOKER';
  END IF;
END;
$test$;

DO $test$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.get_account_closure_tombstone_context_v1(
      'clo_nonexistent_synthetic_test'
    )
  ) THEN
    RAISE EXCEPTION 'unknown closure unexpectedly returned tombstone context';
  END IF;
END;
$test$;
