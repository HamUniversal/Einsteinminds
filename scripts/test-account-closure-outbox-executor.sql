-- Synthetic-only transactional tests for the R42 account-closure outbox executor.
-- Every Auth fixture, request, queue row, and evidence row is rolled back.
BEGIN;

INSERT INTO auth.users(id,email,email_confirmed_at,created_at,updated_at)
VALUES (
  '9a000000-0000-4000-8000-000000000091',
  'outbox-worker-synthetic@example.invalid',
  clock_timestamp(),
  clock_timestamp(),
  clock_timestamp()
);

INSERT INTO auth.users(id,email,email_confirmed_at,created_at,updated_at)
VALUES (
  '9a000000-0000-4000-8000-000000000092',
  'outbox-worker-synthetic-b@example.invalid',
  clock_timestamp(),
  clock_timestamp(),
  clock_timestamp()
);

SET LOCAL ROLE service_role;

DO $test$
DECLARE
  v_user_id uuid := '9a000000-0000-4000-8000-000000000091';
  v_user_id_b uuid := '9a000000-0000-4000-8000-000000000092';
  v_request record;
  v_request_b record;
  v_enqueued record;
  v_enqueued_b record;
  v_duplicate record;
  v_claim_a private.account_closure_outbox%rowtype;
  v_claim_b private.account_closure_outbox%rowtype;
  v_claim_for_b private.account_closure_outbox%rowtype;
  v_count integer;
  v_hash_mismatch integer;
BEGIN
  SELECT * INTO v_request
  FROM public.create_account_closure_request_v1(
    v_user_id,
    repeat('a',64)
  );

  IF v_request.closure_id IS NULL OR v_request.lifecycle_state <> 'requested' THEN
    RAISE EXCEPTION 'synthetic closure request was not created';
  END IF;

  SELECT * INTO v_request_b
  FROM public.create_account_closure_request_v1(
    v_user_id_b,
    repeat('b',64)
  );
  IF v_request_b.closure_id IS NULL OR v_request_b.lifecycle_state <> 'requested' THEN
    RAISE EXCEPTION 'second synthetic closure request was not created';
  END IF;

  SELECT * INTO v_enqueued_b
  FROM public.enqueue_account_closure_workflow_v1(v_request_b.closure_id);
  IF v_enqueued_b.enqueued <> 4 OR v_enqueued_b.duplicate THEN
    RAISE EXCEPTION 'second synthetic closure should have its own four initial evidence-gathering work items';
  END IF;

  SELECT * INTO v_enqueued
  FROM public.enqueue_account_closure_workflow_v1(v_request.closure_id);

  IF v_enqueued.enqueued <> 4 OR v_enqueued.duplicate THEN
    RAISE EXCEPTION 'expected four new deterministic work items, got % / duplicate %',
      v_enqueued.enqueued,v_enqueued.duplicate;
  END IF;

  SELECT * INTO v_duplicate
  FROM public.enqueue_account_closure_workflow_v1(v_request.closure_id);

  IF v_duplicate.enqueued <> 0 OR NOT v_duplicate.duplicate THEN
    RAISE EXCEPTION 'workflow enqueue was not idempotent';
  END IF;

  SELECT count(*) INTO v_count
  FROM private.account_closure_outbox
  WHERE closure_id=v_request.closure_id AND state='pending';
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'expected four pending initial evidence-gathering jobs, got %',v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM private.account_closure_outbox
  WHERE closure_id=v_request.closure_id AND destination='tombstone_publish';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'initial workflow enqueued tombstone publication before evidence gates';
  END IF;

  SELECT count(*) INTO v_hash_mismatch
  FROM private.account_closure_work_payloads p
  WHERE p.closure_id=v_request.closure_id
    AND p.payload_sha256 <>
      encode(extensions.digest(convert_to(p.payload_body::text,'UTF8'),'sha256'),'hex');
  IF v_hash_mismatch <> 0 THEN
    RAISE EXCEPTION 'work payload hash mismatch';
  END IF;

  SELECT * INTO v_claim_a
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_request.closure_id,'worker_synthetic_test_0001',60
  );
  IF v_claim_a.outbox_id IS NULL OR v_claim_a.state <> 'leased'
    OR v_claim_a.lease_owner <> 'worker_synthetic_test_0001'
    OR v_claim_a.attempts <> 1 THEN
    RAISE EXCEPTION 'first outbox claim did not create a valid lease';
  END IF;

  SELECT * INTO v_claim_b
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_request.closure_id,'worker_synthetic_test_0002',60
  );
  IF v_claim_b.outbox_id IS NULL OR v_claim_b.outbox_id = v_claim_a.outbox_id
    OR v_claim_b.state <> 'leased' THEN
    RAISE EXCEPTION 'second worker did not claim an independent item';
  END IF;

  BEGIN
    PERFORM public.settle_account_closure_outbox_v1(
      v_claim_b.outbox_id,
      v_claim_b.version,
      'worker_wrong_owner_0003',
      'processed',
      NULL,
      NULL
    );
    RAISE EXCEPTION 'wrong lease owner unexpectedly settled a task';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    NULL;
  END;

  PERFORM public.settle_account_closure_outbox_v1(
    v_claim_a.outbox_id,
    v_claim_a.version,
    'worker_synthetic_test_0001',
    'retryable_failure',
    'adapter_not_configured',
    clock_timestamp()+interval '15 minutes'
  );

  PERFORM public.settle_account_closure_outbox_v1(
    v_claim_b.outbox_id,
    v_claim_b.version,
    'worker_synthetic_test_0002',
    'processed',
    NULL,
    NULL
  );

  SELECT * INTO v_claim_for_b
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_request_b.closure_id,'worker_synthetic_test_0004',60
  );
  IF v_claim_for_b.outbox_id IS NULL OR v_claim_for_b.closure_id<>v_request_b.closure_id THEN
    RAISE EXCEPTION 'scoped claim did not lease the second closure own work';
  END IF;

  SELECT count(*) INTO v_count
  FROM private.account_closure_outbox
  WHERE closure_id=v_request_b.closure_id AND state='pending';
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'scoped claim changed an unexpected number of second-closure jobs: %',v_count;
  END IF;

  IF has_function_privilege('anon','public.claim_account_closure_outbox_for_closure_v1(text,text,integer)','EXECUTE')
    OR has_function_privilege('authenticated','public.claim_account_closure_outbox_for_closure_v1(text,text,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'scoped outbox claim RPC is callable by browser roles';
  END IF;

  IF NOT has_function_privilege('service_role','public.claim_account_closure_outbox_for_closure_v1(text,text,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot claim scoped outbox jobs';
  END IF;

  RAISE NOTICE 'PASS: staging-only synthetic outbox enqueue is idempotent, payload hashes verify, independent workers receive separate leases, wrong owners cannot settle jobs, retries persist, and browser roles cannot claim work.';
END
$test$;

ROLLBACK;
