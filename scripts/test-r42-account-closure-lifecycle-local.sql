-- Transactional R42 account-closure lifecycle smoke test.
-- Runs only against the disposable local CI replay database.
-- All synthetic Auth/database rows are rolled back; no provider or Auth deletion API is called.

BEGIN;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  (
    '10000000-0000-4000-8000-000000000001',
    'authenticated', 'authenticated', 'closure-owner-a@example.invalid', '',
    clock_timestamp(), '{}'::jsonb, '{}'::jsonb, clock_timestamp(), clock_timestamp()
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    'authenticated', 'authenticated', 'closure-owner-b@example.invalid', '',
    clock_timestamp(), '{}'::jsonb, '{}'::jsonb, clock_timestamp(), clock_timestamp()
  ),
  (
    '30000000-0000-4000-8000-000000000003',
    'authenticated', 'authenticated', 'ordinary-user@example.net', '',
    clock_timestamp(), '{}'::jsonb, '{}'::jsonb, clock_timestamp(), clock_timestamp()
  );

SET LOCAL ROLE service_role;

DO $closure_lifecycle_test$
DECLARE
  v_user_a uuid := '10000000-0000-4000-8000-000000000001';
  v_user_b uuid := '20000000-0000-4000-8000-000000000002';
  v_ordinary_user uuid := '30000000-0000-4000-8000-000000000003';
  v_first record;
  v_duplicate record;
  v_other record;
  v_ordinary record;
  v_work record;
  v_duplicate_work record;
  v_pending record;
  v_claim_a record;
  v_claim_b record;
  v_evidence record;
  v_settled record;
  v_evidence_body jsonb := jsonb_build_object(
    'scope', 'synthetic-staging-only',
    'test', 'local-account-closure-lifecycle'
  );
BEGIN
  -- Durable request creation and idempotent replay.
  SELECT * INTO v_first
  FROM public.create_account_closure_request_v1(v_user_a, repeat('a', 64));
  IF v_first.closure_id IS NULL OR v_first.duplicate IS DISTINCT FROM false
    OR v_first.lifecycle_state <> 'requested' OR v_first.lifecycle_version <> 1 THEN
    RAISE EXCEPTION 'closure_request_initial_state_invalid';
  END IF;

  SELECT * INTO v_duplicate
  FROM public.create_account_closure_request_v1(v_user_a, repeat('a', 64));
  IF v_duplicate.closure_id <> v_first.closure_id
    OR v_duplicate.subject_ref <> v_first.subject_ref
    OR v_duplicate.duplicate IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'closure_request_idempotency_failed';
  END IF;

  -- A second open request for the same subject must be rejected.
  BEGIN
    PERFORM * FROM public.create_account_closure_request_v1(v_user_a, repeat('b', 64));
    RAISE EXCEPTION 'expected_open_request_conflict';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    IF SQLERRM <> 'another_closure_request_is_open' THEN RAISE; END IF;
  END;

  -- A non-synthetic identity must not be allowed to enqueue closure work.
  SELECT * INTO v_ordinary
  FROM public.create_account_closure_request_v1(v_ordinary_user, repeat('d', 64));
  BEGIN
    PERFORM * FROM public.enqueue_account_closure_workflow_v1(v_ordinary.closure_id);
    RAISE EXCEPTION 'expected_synthetic_identity_gate';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'synthetic_staging_identity_required' THEN RAISE; END IF;
  END;

  -- Auth deletion must be impossible before a verified completion receipt exists.
  BEGIN
    PERFORM * FROM public.prepare_account_auth_deletion_v1(v_first.closure_id);
    RAISE EXCEPTION 'expected_verified_receipt_guard';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    IF SQLERRM <> 'verified_closure_receipt_required_before_auth_deletion' THEN RAISE; END IF;
  END;

  -- The durable outbox creates exactly five bounded synthetic workflow tasks,
  -- and a repeat must not create additional tasks.
  SELECT * INTO v_work
  FROM public.enqueue_account_closure_workflow_v1(v_first.closure_id);
  IF v_work.enqueued <> 5 OR v_work.duplicate IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'closure_workflow_initial_enqueue_invalid';
  END IF;

  SELECT * INTO v_duplicate_work
  FROM public.enqueue_account_closure_workflow_v1(v_first.closure_id);
  IF v_duplicate_work.enqueued <> 0 OR v_duplicate_work.duplicate IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'closure_workflow_enqueue_idempotency_failed';
  END IF;

  -- A separate synthetic owner receives an independent closure/outbox.
  SELECT * INTO v_other
  FROM public.create_account_closure_request_v1(v_user_b, repeat('c', 64));
  SELECT * INTO v_work
  FROM public.enqueue_account_closure_workflow_v1(v_other.closure_id);
  IF v_work.enqueued <> 5 OR v_work.duplicate IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'second_closure_workflow_enqueue_invalid';
  END IF;

  SELECT o.outbox_id, o.destination
  INTO v_pending
  FROM private.account_closure_outbox o
  WHERE o.closure_id = v_first.closure_id
  ORDER BY o.created_at, o.outbox_id
  LIMIT 1;
  IF v_pending.outbox_id IS NULL THEN
    RAISE EXCEPTION 'closure_outbox_task_missing';
  END IF;

  -- Evidence cannot be recorded against an unleased task.
  BEGIN
    PERFORM * FROM public.record_account_closure_execution_evidence_v1(
      v_first.closure_id,
      v_pending.outbox_id,
      v_pending.destination,
      'local_lifecycle_test',
      v_evidence_body
    );
    RAISE EXCEPTION 'expected_active_lease_guard';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    IF SQLERRM <> 'active_outbox_lease_required_for_execution_evidence' THEN RAISE; END IF;
  END;

  -- Closure-scoped claims must never lease another subject's tasks.
  SELECT * INTO v_claim_a
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_first.closure_id, 'worker_smoke_acceptance_a0001', 60
  );
  IF v_claim_a.outbox_id IS NULL OR v_claim_a.closure_id <> v_first.closure_id
    OR v_claim_a.state <> 'leased' THEN
    RAISE EXCEPTION 'first_closure_scoped_claim_failed';
  END IF;

  SELECT * INTO v_claim_b
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_other.closure_id, 'worker_smoke_acceptance_b0001', 60
  );
  IF v_claim_b.outbox_id IS NULL OR v_claim_b.closure_id <> v_other.closure_id
    OR v_claim_b.outbox_id = v_claim_a.outbox_id THEN
    RAISE EXCEPTION 'second_closure_scoped_claim_failed';
  END IF;

  -- The current lease is required for evidence and must bind the exact task.
  SELECT * INTO v_evidence
  FROM public.record_account_closure_execution_evidence_v1(
    v_first.closure_id,
    v_claim_a.outbox_id,
    v_claim_a.destination,
    'local_lifecycle_test',
    v_evidence_body
  );
  IF v_evidence.evidence_ref IS NULL
    OR v_evidence.evidence_sha256 <>
      encode(extensions.digest(convert_to(v_evidence_body::text, 'UTF8'), 'sha256'), 'hex') THEN
    RAISE EXCEPTION 'closure_execution_evidence_hash_invalid';
  END IF;

  -- A different worker cannot settle this lease.
  BEGIN
    PERFORM public.settle_account_closure_outbox_v1(
      v_claim_a.outbox_id,
      v_claim_a.version,
      'worker_smoke_acceptance_wrong0001',
      'processed'
    );
    RAISE EXCEPTION 'expected_outbox_lease_owner_guard';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    IF SQLERRM <> 'outbox_lease_not_owned_or_expired' THEN RAISE; END IF;
  END;

  -- The owning worker can settle once, and settlement releases the lease.
  PERFORM public.settle_account_closure_outbox_v1(
    v_claim_a.outbox_id,
    v_claim_a.version,
    'worker_smoke_acceptance_a0001',
    'processed'
  );
  SELECT o.state, o.lease_owner
  INTO v_settled
  FROM private.account_closure_outbox o
  WHERE o.outbox_id = v_claim_a.outbox_id;
  IF v_settled.state <> 'processed' OR v_settled.lease_owner IS NOT NULL THEN
    RAISE EXCEPTION 'closure_outbox_settlement_invalid';
  END IF;

  RAISE NOTICE 'R42_ACCOUNT_CLOSURE_LIFECYCLE_PASS: request/idempotency/conflict, synthetic identity, pre-receipt Auth deletion guard, five-task outbox, scoped leases, evidence hash, worker ownership and settlement all passed';
END;
$closure_lifecycle_test$;

RESET ROLE;
ROLLBACK;
