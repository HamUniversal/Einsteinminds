-- Synthetic-only integration test for evidence-bound Auth deletion attestation.
-- The fixture identity, closure, target, receipts and evidence are all rolled back.
BEGIN;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  '9a000000-0000-4000-8000-000000000199',
  'authenticated','authenticated','auth-delete-evidence-synthetic@example.invalid','',
  clock_timestamp(),'{}'::jsonb,'{}'::jsonb,clock_timestamp(),clock_timestamp()
);

CREATE TEMP TABLE auth_deletion_evidence_fixture (
  closure_id text NOT NULL,
  outbox_id text NOT NULL,
  user_sha256 text NOT NULL,
  bad_evidence_ref text NOT NULL,
  good_evidence_ref text NOT NULL,
  actor_ref text NOT NULL
) ON COMMIT DROP;
GRANT SELECT ON pg_temp.auth_deletion_evidence_fixture TO service_role;

DO $setup$
DECLARE
  v_request record;
  v_prepared record;
  v_prepared_retry record;
  v_target record;
  v_claim record;
  v_bad record;
  v_good record;
  v_user_id uuid := '9a000000-0000-4000-8000-000000000199';
  v_user_hash text := encode(extensions.digest(convert_to(v_user_id::text,'UTF8'),'sha256'),'hex');
  v_actor text := 'actor_auth_delete_test_0001';
BEGIN
  SELECT * INTO v_request
  FROM public.create_account_closure_request_v1(v_user_id,repeat('9',64));
  IF v_request.closure_id IS NULL OR v_request.lifecycle_state<>'requested' THEN
    RAISE EXCEPTION 'synthetic closure setup failed';
  END IF;

  -- This test injects a test-only receipt to isolate the deletion-attestation RPC.
  -- It does not claim that the external 22-category closure gates have been satisfied.
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,closed_at=clock_timestamp(),
      updated_at=clock_timestamp()
  WHERE closure_id=v_request.closure_id;

  INSERT INTO private.account_closure_completion_receipts (
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    'rcpt_auth_delete_test_0001',v_request.closure_id,
    'completed_with_retention',false,'1.1.0',22,
    jsonb_build_object('testOnly',true,'scope','synthetic-auth-deletion-attestation-test'),
    repeat('a',64),clock_timestamp()+interval '366 days'
  );

  -- Prepare a deletion target, then simulate a worker crash before detachment.
  SELECT * INTO v_prepared
  FROM public.prepare_account_auth_deletion_v1(v_request.closure_id);
  IF v_prepared.auth_user_id IS DISTINCT FROM v_user_id
    OR v_prepared.auth_user_sha256<>v_user_hash
    OR v_prepared.already_deleted THEN
    RAISE EXCEPTION 'initial synthetic Auth deletion target preparation failed';
  END IF;

  -- The next worker must be able to resume the same target while the subject
  -- is still active, then the normal worker sequence detaches it.
  SELECT * INTO v_prepared_retry
  FROM public.prepare_account_auth_deletion_v1(v_request.closure_id);
  IF v_prepared_retry.auth_user_id IS DISTINCT FROM v_user_id
    OR v_prepared_retry.auth_user_sha256<>v_user_hash
    OR v_prepared_retry.already_deleted THEN
    RAISE EXCEPTION 'prepared Auth deletion target did not resume idempotently before detachment';
  END IF;

  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_request.subject_ref AND auth_user_id=v_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'synthetic subject detachment failed'; END IF;

  SELECT * INTO v_target
  FROM public.enqueue_account_auth_deletion_task_v1(v_request.closure_id);
  IF v_target.outbox_id IS NULL OR v_target.duplicate THEN
    RAISE EXCEPTION 'synthetic Auth deletion outbox task was not created';
  END IF;

  BEGIN
    PERFORM * FROM public.record_account_closure_execution_evidence_v1(
      v_request.closure_id,v_target.outbox_id,'auth_identity_delete',
      'auth_user_deleted_verified',jsonb_build_object('verifiedAbsent',true)
    );
    RAISE EXCEPTION 'execution evidence was accepted without an active worker lease';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  SELECT * INTO v_claim
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_request.closure_id,'worker_auth_delete_test_0001',60
  );
  IF v_claim.outbox_id IS DISTINCT FROM v_target.outbox_id
    OR v_claim.state<>'leased'
    OR v_claim.lease_owner<>'worker_auth_delete_test_0001' THEN
    RAISE EXCEPTION 'synthetic Auth deletion task did not receive a scoped worker lease';
  END IF;

  SELECT * INTO v_bad
  FROM public.record_account_closure_execution_evidence_v1(
    v_request.closure_id,v_target.outbox_id,'auth_identity_delete',
    'auth_user_deleted_verified',
    jsonb_build_object(
      'authUserSha256',v_user_hash,
      'deleteApiInvoked',true,
      'alreadyMarkedDeleted',false,
      'verifiedAbsent',false,
      'scope','synthetic-staging-only'
    )
  );
  SELECT * INTO v_good
  FROM public.record_account_closure_execution_evidence_v1(
    v_request.closure_id,v_target.outbox_id,'auth_identity_delete',
    'auth_user_deleted_verified',
    jsonb_build_object(
      'authUserSha256',v_user_hash,
      'deleteApiInvoked',true,
      'alreadyMarkedDeleted',false,
      'verifiedAbsent',true,
      'scope','synthetic-staging-only'
    )
  );

  INSERT INTO pg_temp.auth_deletion_evidence_fixture(
    closure_id,outbox_id,user_sha256,bad_evidence_ref,good_evidence_ref,actor_ref
  ) VALUES (
    v_request.closure_id,v_target.outbox_id,v_user_hash,v_bad.evidence_ref,v_good.evidence_ref,v_actor
  );
END
$setup$;

SET LOCAL ROLE service_role;

DO $assertions$
DECLARE
  v_fixture record;
  v_target private.account_closure_auth_deletion_targets%rowtype;
  v_retry record;
BEGIN
  SELECT * INTO v_fixture FROM pg_temp.auth_deletion_evidence_fixture;
  IF NOT FOUND THEN RAISE EXCEPTION 'synthetic Auth deletion fixture missing'; END IF;

  BEGIN
    PERFORM public.mark_account_auth_deleted_v1(
      v_fixture.closure_id,v_fixture.user_sha256,v_fixture.bad_evidence_ref,v_fixture.actor_ref
    );
    RAISE EXCEPTION 'Auth deletion marker accepted evidence without verified absence';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    PERFORM public.mark_account_auth_deleted_v1(
      v_fixture.closure_id,repeat('f',64),v_fixture.good_evidence_ref,v_fixture.actor_ref
    );
    RAISE EXCEPTION 'Auth deletion marker accepted a mismatched subject hash';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    PERFORM public.mark_account_auth_deleted_v1(
      v_fixture.closure_id,v_fixture.user_sha256,'evd_missing_test_evidence_01',v_fixture.actor_ref
    );
    RAISE EXCEPTION 'Auth deletion marker accepted a non-existent evidence reference';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  IF NOT public.mark_account_auth_deleted_v1(
    v_fixture.closure_id,v_fixture.user_sha256,v_fixture.good_evidence_ref,v_fixture.actor_ref
  ) THEN
    RAISE EXCEPTION 'valid evidence-bound Auth deletion marker did not apply';
  END IF;

  -- Simulate a retry after deletion-marker commit but before queue settlement:
  -- a new worker has a new lease/actor and records fresh verified-absence evidence.
  SELECT * INTO v_retry
  FROM public.record_account_closure_execution_evidence_v1(
    v_fixture.closure_id,v_fixture.outbox_id,'auth_identity_delete',
    'auth_user_deleted_verified',
    jsonb_build_object(
      'authUserSha256',v_fixture.user_sha256,
      'deleteApiInvoked',false,
      'alreadyMarkedDeleted',true,
      'verifiedAbsent',true,
      'scope','synthetic-staging-only'
    )
  );
  IF NOT public.mark_account_auth_deleted_v1(
    v_fixture.closure_id,v_fixture.user_sha256,v_retry.evidence_ref,'actor_auth_delete_retry_0002'
  ) THEN
    RAISE EXCEPTION 'retry with fresh verified evidence and actor was not idempotent';
  END IF;

  SELECT * INTO v_target
  FROM private.account_closure_auth_deletion_targets
  WHERE closure_id=v_fixture.closure_id;
  IF NOT FOUND OR v_target.state<>'deleted'
    OR v_target.auth_user_id IS NOT NULL
    OR v_target.deletion_evidence_ref<>v_fixture.good_evidence_ref
    OR v_target.actor_ref<>v_fixture.actor_ref THEN
    RAISE EXCEPTION 'Auth deletion marker did not persist the exact verified evidence reference';
  END IF;

  IF has_function_privilege('anon','public.mark_account_auth_deleted_v1(text,text,text,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.mark_account_auth_deleted_v1(text,text,text,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.mark_account_auth_deleted_v1(text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Auth deletion attestation RPC ACL is not service_role-only';
  END IF;

  RAISE NOTICE 'PASS: Auth deletion marker requires a verified, matching, hash-bound execution evidence row; rejects false/missing evidence and subject-hash mismatches; remains idempotent and service_role-only.';
END
$assertions$;

RESET ROLE;
ROLLBACK;

SELECT 'PASS: synthetic Auth deletion attestation evidence binding; no identity or closure fixture persisted.' AS result;
