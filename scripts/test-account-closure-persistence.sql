-- Durable account-closure persistence, outbox and restore quarantine tests.
-- Synthetic fixtures only; this script runs in disposable local Supabase CI.
BEGIN;

DO $acl$
DECLARE
  v_table text;
  v_function regprocedure;
  v_record record;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'private.account_subject_refs',
    'private.account_closure_operations',
    'private.account_closure_events',
    'private.account_closure_dispositions',
    'private.account_closure_disposition_events',
    'private.account_closure_outbox',
    'private.account_closure_work_payloads',
    'private.account_closure_execution_evidence',
    'private.account_closure_auth_deletion_targets',
    'private.account_closure_backup_inventories',
    'private.account_closure_backup_snapshots',
    'private.account_closure_assurance_evidence',
    'private.account_closure_tombstone_sidecars',
    'private.account_closure_assurance_evidence',
    'private.account_closure_completion_receipts',
    'private.account_closure_work_payloads',
    'private.account_closure_execution_evidence',
    'private.account_restore_quarantines',
    'private.account_restore_tombstone_replays',
    'private.account_restore_replay_targets',
    'private.account_restore_replay_dispositions',
    'private.account_restore_release_checks'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.oid = v_table::regclass AND c.relrowsecurity = true
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on %', v_table;
    END IF;
    IF has_table_privilege('anon', v_table, 'SELECT')
      OR has_table_privilege('authenticated', v_table, 'SELECT') THEN
      RAISE EXCEPTION 'Browser role can read %', v_table;
    END IF;
    IF NOT has_table_privilege('service_role', v_table, 'SELECT') THEN
      RAISE EXCEPTION 'service_role cannot read %', v_table;
    END IF;
  END LOOP;

  IF has_schema_privilege('anon','private','USAGE')
    OR has_schema_privilege('authenticated','private','USAGE') THEN
    RAISE EXCEPTION 'Browser role has private schema usage';
  END IF;

  FOREACH v_function IN ARRAY ARRAY[
    'public.create_account_closure_request_v1(uuid,text)'::regprocedure,
    'public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text)'::regprocedure,
    'public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,text,timestamptz)'::regprocedure,
    'public.enqueue_account_closure_task_v1(text,text,text,text,text,integer)'::regprocedure,
    'public.claim_account_closure_outbox_v1(text,integer)'::regprocedure,
    'public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz)'::regprocedure,
    'public.start_account_restore_quarantine_v1(text,text)'::regprocedure,
    'public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text)'::regprocedure,
    'public.finalize_account_closure_v1(text,bigint,text,text,text)'::regprocedure,
    'public.detach_closed_account_subject_ref_v1(text,bigint)'::regprocedure,
    'public.enqueue_account_closure_workflow_v1(text)'::regprocedure,
    'public.get_account_closure_worker_context_v1(text)'::regprocedure,
    'public.get_account_closure_subject_binding_v1(text)'::regprocedure,
    'public.get_account_closure_disposition_v1(text,text)'::regprocedure,
    'public.get_account_closure_outbox_dependencies_v1(text,text)'::regprocedure,
    'public.record_account_closure_execution_evidence_v1(text,text,text,text,jsonb)'::regprocedure,
    'public.prepare_account_auth_deletion_v1(text)'::regprocedure,
    'public.mark_account_auth_deleted_v1(text,text,text,text)'::regprocedure,
    'public.enqueue_account_auth_deletion_task_v1(text)'::regprocedure,
    'public.claim_account_closure_outbox_for_closure_v1(text,text,integer)'::regprocedure
  ]
  LOOP
    IF has_function_privilege('anon', v_function, 'EXECUTE')
      OR has_function_privilege('authenticated', v_function, 'EXECUTE')
      OR NOT has_function_privilege('service_role', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'RPC ACL is not service_role-only: %', v_function;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f',p.proowner))) acl
      WHERE p.oid = v_function AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
    ) THEN
      RAISE EXCEPTION 'PUBLIC can execute %', v_function;
    END IF;
    IF (SELECT prosecdef FROM pg_proc WHERE oid=v_function) IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'RPC must remain SECURITY INVOKER: %', v_function;
    END IF;
    IF NOT ((SELECT COALESCE(proconfig,ARRAY[]::text[]) FROM pg_proc WHERE oid=v_function)
      @> ARRAY['search_path=""']) THEN
      RAISE EXCEPTION 'RPC must pin empty search_path: %', v_function;
    END IF;
  END LOOP;

  FOREACH v_table IN ARRAY ARRAY[
    'private.account_closure_events',
    'private.account_closure_disposition_events',
    'private.account_closure_backup_snapshots',
    'private.account_closure_assurance_evidence',
    'private.account_closure_tombstone_sidecars',
    'private.account_closure_completion_receipts',
    'private.account_restore_tombstone_replays',
    'private.account_restore_release_checks'
  ]
  LOOP
    IF has_table_privilege('service_role',v_table,'UPDATE')
      OR has_table_privilege('service_role',v_table,'DELETE')
      OR has_table_privilege('service_role',v_table,'TRUNCATE') THEN
      RAISE EXCEPTION 'Append-only evidence table permits mutation: %', v_table;
    END IF;
  END LOOP;

  IF to_regprocedure('public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Caller-asserted tombstone replay RPC must not exist';
  END IF;
  IF to_regprocedure('public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'Caller-asserted boolean restore release RPC must not exist';
  END IF;
  IF has_table_privilege('service_role','private.account_restore_tombstone_replays','INSERT') THEN
    RAISE EXCEPTION 'service_role must not insert unverified tombstone replay receipts';
  END IF;
END
$acl$;

DO $replay_acl$
DECLARE
  v_function regprocedure;
BEGIN
  FOREACH v_function IN ARRAY ARRAY[
    'public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb)'::regprocedure,
    'public.record_account_restore_replay_disposition_v2(text,text,text)'::regprocedure,
    'public.purge_account_restore_replay_flow_state_v2(text)'::regprocedure,
    'public.mark_account_restore_replay_auth_deleted_v2(text,text)'::regprocedure,
    'public.finalize_account_restore_replay_v2(text,text)'::regprocedure,
    'public.record_account_restore_release_check_v2(text,text,text,text)'::regprocedure,
    'public.release_account_restore_quarantine_v2(text,text,text)'::regprocedure
  ]
  LOOP
    IF has_function_privilege('anon',v_function,'EXECUTE')
      OR has_function_privilege('authenticated',v_function,'EXECUTE')
      OR NOT has_function_privilege('service_role',v_function,'EXECUTE') THEN
      RAISE EXCEPTION 'Replay RPC ACL is not service_role-only: %', v_function;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid=v_function AND acl.grantee=0 AND acl.privilege_type='EXECUTE'
    ) THEN
      RAISE EXCEPTION 'PUBLIC can execute replay RPC %',v_function;
    END IF;
    IF (SELECT prosecdef FROM pg_proc WHERE oid=v_function) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Replay RPC must be SECURITY DEFINER: %',v_function;
    END IF;
    IF NOT ((SELECT COALESCE(proconfig,ARRAY[]::text[]) FROM pg_proc WHERE oid=v_function)
      @> ARRAY['search_path=""']) THEN
      RAISE EXCEPTION 'Replay RPC must pin empty search_path: %',v_function;
    END IF;
  END LOOP;

  IF has_table_privilege('service_role','private.account_restore_replay_targets','INSERT')
    OR has_table_privilege('service_role','private.account_restore_replay_targets','UPDATE')
    OR has_table_privilege('service_role','private.account_restore_replay_targets','DELETE')
    OR has_table_privilege('service_role','private.account_restore_replay_targets','TRUNCATE')
    OR has_table_privilege('service_role','private.account_restore_replay_dispositions','INSERT')
    OR has_table_privilege('service_role','private.account_restore_replay_dispositions','UPDATE')
    OR has_table_privilege('service_role','private.account_restore_replay_dispositions','DELETE')
    OR has_table_privilege('service_role','private.account_restore_replay_dispositions','TRUNCATE')
    OR has_table_privilege('service_role','private.account_restore_tombstone_replays','INSERT')
    OR has_table_privilege('service_role','private.account_restore_release_checks','INSERT') THEN
    RAISE EXCEPTION 'service_role must not bypass replay receipt RPCs with direct table writes';
  END IF;
END
$replay_acl$;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  '9a000000-0000-4000-8000-000000000001',
  'authenticated','authenticated','closure-synthetic-owner@example.invalid','',
  now(),'{}'::jsonb,'{}'::jsonb,now(),now()
);

SET LOCAL ROLE service_role;

DO $flow$
DECLARE
  v_create record;
  v_dup record;
  v_transition record;
  v_disposition record;
  v_task record;
  v_settled boolean;
  v_count integer;
  v_failed boolean := false;
  v_payload_ref text;
  v_payload_body jsonb;
  v_payload_hash text;
BEGIN
  SELECT * INTO v_create
  FROM public.create_account_closure_request_v1(
    '9a000000-0000-4000-8000-000000000001'::uuid,
    repeat('a',64)
  );
  IF v_create.closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR v_create.subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR v_create.lifecycle_state <> 'requested'
    OR v_create.lifecycle_version <> 1
    OR v_create.duplicate THEN
    RAISE EXCEPTION 'Initial closure request is invalid';
  END IF;

  SELECT * INTO v_dup
  FROM public.create_account_closure_request_v1(
    '9a000000-0000-4000-8000-000000000001'::uuid,
    repeat('a',64)
  );
  IF v_dup.closure_id <> v_create.closure_id OR NOT v_dup.duplicate THEN
    RAISE EXCEPTION 'Closure request idempotency failed';
  END IF;

  SELECT count(*) INTO v_count
  FROM private.account_closure_dispositions
  WHERE closure_id = v_create.closure_id;
  IF v_count <> 22 THEN RAISE EXCEPTION 'Expected all 22 account-source categories'; END IF;

  SELECT * INTO v_transition FROM public.transition_account_closure_v1(
    v_create.closure_id,1,'evt_aaaaaaaaaaaa1','verified',
    'actor_aaaaaaaaaaaa1','evd_aaaaaaaaaaaa1',NULL,NULL,NULL
  );
  IF NOT v_transition.applied OR v_transition.current_version <> 2
    OR v_transition.current_state <> 'verified' THEN
    RAISE EXCEPTION 'Verified transition failed';
  END IF;

  SELECT * INTO v_transition FROM public.transition_account_closure_v1(
    v_create.closure_id,1,'evt_aaaaaaaaaaaa1','verified',
    'actor_aaaaaaaaaaaa1','evd_aaaaaaaaaaaa1',NULL,NULL,NULL
  );
  IF NOT v_transition.duplicate OR v_transition.current_version <> 2 THEN
    RAISE EXCEPTION 'Transition replay was not idempotent';
  END IF;

  SELECT * INTO v_transition FROM public.transition_account_closure_v1(
    v_create.closure_id,2,'evt_aaaaaaaaaaaa2','blocked',
    'actor_aaaaaaaaaaaa1','evd_aaaaaaaaaaaa2','provider_status_unavailable',NULL,NULL
  );
  IF v_transition.current_state <> 'blocked' OR v_transition.current_version <> 3 THEN
    RAISE EXCEPTION 'Blocking transition failed';
  END IF;

  BEGIN
    PERFORM * FROM public.transition_account_closure_v1(
      v_create.closure_id,3,'evt_aaaaaaaaaaaa3','activity_frozen',
      'actor_aaaaaaaaaaaa1','evd_aaaaaaaaaaaa3',NULL,NULL,NULL
    );
    RAISE EXCEPTION 'Blocked closure resumed without resolution evidence';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  SELECT * INTO v_transition FROM public.transition_account_closure_v1(
    v_create.closure_id,3,'evt_aaaaaaaaaaaa4','verified',
    'actor_aaaaaaaaaaaa1','evd_aaaaaaaaaaaa4',NULL,NULL,'evd_aaaaaaaaaaaab'
  );
  IF v_transition.current_state <> 'verified' OR v_transition.current_version <> 4 THEN
    RAISE EXCEPTION 'Blocked closure could not safely resume';
  END IF;

  FOR v_count IN 1..6 LOOP
    SELECT * INTO v_transition FROM public.transition_account_closure_v1(
      v_create.closure_id,
      4 + v_count - 1,
      'evt_aaaaaaaaaa' || lpad(v_count::text,2,'0') || 'x',
      (ARRAY[
        'activity_frozen','export_prepared','billing_resolved',
        'primary_data_disposition','processor_disposition_pending','backup_expiry_pending'
      ])[v_count],
      'actor_aaaaaaaaaaaa1',
      'evd_aaaaaaaaaa' || lpad(v_count::text,2,'0') || 'x',
      NULL,NULL,NULL
    );
    IF NOT v_transition.applied THEN
      RAISE EXCEPTION 'Lifecycle phase % did not apply', v_count;
    END IF;
  END LOOP;

  SELECT * INTO v_disposition FROM public.set_account_closure_disposition_v1(
    v_create.closure_id,'profile',1,'evt_bbbbbbbbbbbb1',
    'completed','actor_aaaaaaaaaaaa1','evd_bbbbbbbbbbbb1',NULL,NULL
  );
  IF NOT v_disposition.applied OR v_disposition.current_revision <> 2 THEN
    RAISE EXCEPTION 'Category disposition CAS update failed';
  END IF;

  v_payload_ref := 'wrk_' || repeat('c',12);
  v_payload_body := jsonb_build_object(
    'schemaVersion','1.0.0','closureId',v_create.closure_id,
    'destination','paypal_subscription_cancel',
    'categoryKey','paypal_subscription_metadata','scope','synthetic-test-only'
  );
  v_payload_hash := encode(extensions.digest(convert_to(v_payload_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_work_payloads(
    payload_ref,closure_id,category_key,destination,payload_body,payload_sha256
  ) VALUES (
    v_payload_ref,v_create.closure_id,'paypal_subscription_metadata',
    'paypal_subscription_cancel',v_payload_body,v_payload_hash
  );
  SELECT * INTO v_task FROM public.enqueue_account_closure_task_v1(
    v_create.closure_id,'paypal_subscription_metadata','paypal_subscription_cancel',
    repeat('b',64),v_payload_ref,3
  );
  IF v_task.duplicate OR v_task.outbox_id IS NULL THEN
    RAISE EXCEPTION 'Outbox task creation failed';
  END IF;
  SELECT * INTO v_task FROM public.enqueue_account_closure_task_v1(
    v_create.closure_id,'paypal_subscription_metadata','paypal_subscription_cancel',
    repeat('b',64),v_payload_ref,3
  );
  IF NOT v_task.duplicate THEN RAISE EXCEPTION 'Outbox enqueue idempotency failed'; END IF;

  SELECT * INTO v_task FROM public.claim_account_closure_outbox_v1('worker_aaaaaaaaaaaa1',30);
  IF v_task.state <> 'leased' OR v_task.attempts <> 1 OR v_task.lease_owner <> 'worker_aaaaaaaaaaaa1' THEN
    RAISE EXCEPTION 'Outbox claim/lease failed';
  END IF;
  v_settled := public.settle_account_closure_outbox_v1(
    v_task.outbox_id,v_task.version,'worker_aaaaaaaaaaaa1','processed',NULL,NULL
  );
  IF NOT v_settled THEN RAISE EXCEPTION 'Outbox settlement failed'; END IF;

  -- An expired lease is recoverable, and the stale worker cannot settle after takeover.
  v_payload_ref := 'wrk_' || repeat('d',12);
  v_payload_body := jsonb_build_object(
    'schemaVersion','1.0.0','closureId',v_create.closure_id,
    'destination','log_disposition',
    'categoryKey','runtime_logs','scope','synthetic-test-only'
  );
  v_payload_hash := encode(extensions.digest(convert_to(v_payload_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_work_payloads(
    payload_ref,closure_id,category_key,destination,payload_body,payload_sha256
  ) VALUES (
    v_payload_ref,v_create.closure_id,'runtime_logs',
    'log_disposition',v_payload_body,v_payload_hash
  );
  SELECT * INTO v_task FROM public.enqueue_account_closure_task_v1(
    v_create.closure_id,'runtime_logs','log_disposition',
    repeat('d',64),v_payload_ref,3
  );
  SELECT * INTO v_task FROM public.claim_account_closure_outbox_v1('worker_bbbbbbbbbbbb1',30);
  IF v_task.state <> 'leased' OR v_task.attempts <> 1 THEN
    RAISE EXCEPTION 'Second outbox claim did not create a first lease';
  END IF;
  UPDATE private.account_closure_outbox
  SET lease_expires_at = clock_timestamp() - interval '1 second'
  WHERE outbox_id = v_task.outbox_id;
  SELECT * INTO v_dup FROM public.claim_account_closure_outbox_v1('worker_cccccccccccc1',30);
  IF v_dup.outbox_id <> v_task.outbox_id
    OR v_dup.lease_owner <> 'worker_cccccccccccc1'
    OR v_dup.attempts <> 2 OR v_dup.version <> v_task.version + 1 THEN
    RAISE EXCEPTION 'Expired outbox lease was not reclaimed by the next worker';
  END IF;
  BEGIN
    PERFORM public.settle_account_closure_outbox_v1(
      v_dup.outbox_id,v_task.version,'worker_bbbbbbbbbbbb1','processed',NULL,NULL
    );
    RAISE EXCEPTION 'Stale worker settled a task after lease takeover';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
  v_settled := public.settle_account_closure_outbox_v1(
    v_dup.outbox_id,v_dup.version,'worker_cccccccccccc1','processed',NULL,NULL
  );
  IF NOT v_settled THEN RAISE EXCEPTION 'Current lease owner could not settle task'; END IF;

  BEGIN
    PERFORM * FROM public.finalize_account_closure_v1(
      v_create.closure_id,10,'rcpt_aaaaaaaaaaaa1','actor_aaaaaaaaaaaa1','evd_dddddddddddd1'
    );
    RAISE EXCEPTION 'Closure finalized with 21 unresolved categories and missing proof';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  -- A restore remains isolated until the manifest and every tombstone replay reconcile.
  PERFORM public.start_account_restore_quarantine_v1('rst_aaaaaaaaaaaa1','snap_aaaaaaaaaaaa1');
  BEGIN
    PERFORM public.attest_account_restore_sidecar_manifest_v1(
      'rst_aaaaaaaaaaaa1',NULL,repeat('c',64),'evd_eeeeeeeeeeee1'
    );
    RAISE EXCEPTION 'Restore manifest accepted a NULL tombstone count';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  IF NOT public.attest_account_restore_sidecar_manifest_v1(
    'rst_aaaaaaaaaaaa1',2,repeat('c',64),'evd_eeeeeeeeeeee1'
  ) THEN RAISE EXCEPTION 'Restore sidecar attestation failed'; END IF;
  -- No caller may assert replay completion. Until a trusted executor performs
  -- the delete and verifies all post-conditions, even all-true release flags fail closed.
  BEGIN
    PERFORM public.release_account_restore_quarantine_v2(
      'rst_aaaaaaaaaaaa1','actor_aaaaaaaaaaaa1','evd_eeeeeeeeeeee3'
    );
    RAISE EXCEPTION 'Restore released without any trusted tombstone replay receipt';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  IF EXISTS (
    SELECT 1 FROM private.account_restore_tombstone_replays
    WHERE restore_ref='rst_aaaaaaaaaaaa1'
  ) THEN
    RAISE EXCEPTION 'Unverified tombstone replay rows must not exist';
  END IF;
END
$flow$;

RESET ROLE;

DO $auth_delete_gate$
BEGIN
  BEGIN
    DELETE FROM auth.users WHERE id='9a000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Auth deletion bypassed the durable closure binding gate';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END
$auth_delete_gate$;

ROLLBACK;

SELECT 'PASS: account closure is durable, idempotent, versioned, service-role-only; restore remains fail-closed until a trusted tombstone executor exists.' AS result;
