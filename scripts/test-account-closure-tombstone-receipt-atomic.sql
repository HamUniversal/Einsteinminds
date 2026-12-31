-- Atomic synthetic-only tombstone receipt -> sidecar -> outbox settlement regression.
-- All Auth identities, lifecycle records, evidence, outbox jobs and sidecars roll back.
BEGIN;

INSERT INTO auth.users(id,email,email_confirmed_at,created_at,updated_at)
VALUES (
  '9a000000-0000-4000-8000-000000000097',
  'tombstone-receipt-synthetic@example.invalid',
  clock_timestamp(),
  clock_timestamp(),
  clock_timestamp()
);

SET LOCAL ROLE service_role;

DO $test$
DECLARE
  v_user_id uuid := '9a000000-0000-4000-8000-000000000097';
  v_request record;
  v_transition record;
  v_enqueue record;
  v_claim private.account_closure_outbox%rowtype;
  v_context record;
  v_payload record;
  v_result record;
  v_replay record;
  v_category record;
  v_state text;
  v_expected_version bigint;
  v_index integer := 0;
  v_message text;
  v_count integer;
  v_worker_ref text := 'worker_tombreceipt_test_0001';
  v_tombstone_ref text := 'tmb_synth_tombreceipt_0001';
  v_evidence_body jsonb;
BEGIN
  SELECT * INTO v_request
  FROM public.create_account_closure_request_v1(v_user_id,repeat('a',64));
  IF v_request.closure_id IS NULL OR v_request.lifecycle_state<>'requested' THEN
    RAISE EXCEPTION 'synthetic tombstone receipt closure request failed';
  END IF;

  SELECT * INTO v_enqueue
  FROM public.enqueue_account_closure_workflow_v1(v_request.closure_id);
  IF v_enqueue.enqueued<>4 OR v_enqueue.duplicate THEN
    RAISE EXCEPTION 'expected four initial evidence-gathering tasks';
  END IF;

  v_expected_version := v_request.lifecycle_version;
  FOREACH v_state IN ARRAY ARRAY[
    'verified','activity_frozen','export_prepared','billing_resolved',
    'primary_data_disposition','processor_disposition_pending','backup_expiry_pending'
  ]
  LOOP
    v_index := v_index + 1;
    SELECT * INTO v_transition
    FROM public.transition_account_closure_v1(
      v_request.closure_id,
      v_expected_version,
      'evt_tombreceipt_stage_'||lpad(v_index::text,2,'0'),
      v_state,
      'actor_tombreceipt_test_0001',
      'evd_tombreceipt_stage_'||lpad(v_index::text,2,'0'),
      NULL,NULL,NULL
    );
    IF NOT v_transition.applied OR v_transition.current_state<>v_state THEN
      RAISE EXCEPTION 'synthetic lifecycle transition failed at %',v_state;
    END IF;
    v_expected_version := v_transition.current_version;
  END LOOP;

  FOR v_category IN
    SELECT c.category_key
    FROM private.account_closure_category_catalog c
    WHERE c.required=true
    ORDER BY c.category_key
  LOOP
    IF v_category.category_key='storage_and_backups' THEN
      PERFORM * FROM public.set_account_closure_disposition_v1(
        v_request.closure_id,
        v_category.category_key,
        1,
        'evt_tombreceipt_category_'||md5(v_category.category_key),
        'retained',
        'actor_tombreceipt_test_0001',
        'evd_tombreceipt_category_'||md5(v_category.category_key),
        'provider_backup_expiry',
        clock_timestamp()+interval '120 days'
      );
    ELSE
      PERFORM * FROM public.set_account_closure_disposition_v1(
        v_request.closure_id,
        v_category.category_key,
        1,
        'evt_tombreceipt_category_'||md5(v_category.category_key),
        'completed',
        'actor_tombreceipt_test_0001',
        'evd_tombreceipt_category_'||md5(v_category.category_key),
        NULL,NULL
      );
    END IF;
  END LOOP;

  INSERT INTO private.account_closure_backup_inventories(
    closure_id,inventory_complete,no_preclosure_backups_attested,
    inventory_evidence_ref,inventoried_at,actor_ref
  ) VALUES (
    v_request.closure_id,true,false,'evd_tombreceipt_inventory_0001',
    clock_timestamp(),'actor_tombreceipt_test_0001'
  );

  INSERT INTO private.account_closure_backup_snapshots(
    snapshot_ref,closure_id,provider_code,snapshot_created_at,expires_at,
    expiry_verified,evidence_ref
  ) VALUES (
    'snap_tombreceipt_snapshot_0001',v_request.closure_id,'supabase',
    clock_timestamp(),clock_timestamp()+interval '60 days',true,
    'evd_tombreceipt_expiry_0001'
  );

  INSERT INTO private.account_closure_assurance_evidence(
    closure_id,assurance_key,verified,evidence_ref,actor_ref
  ) VALUES
    (v_request.closure_id,'primary_data_disposition',true,'evd_tombreceipt_assurance_primary', 'actor_tombreceipt_test_0001'),
    (v_request.closure_id,'provider_disposition',true,'evd_tombreceipt_assurance_provider','actor_tombreceipt_test_0001'),
    (v_request.closure_id,'log_disposition',true,'evd_tombreceipt_assurance_logs','actor_tombreceipt_test_0001'),
    (v_request.closure_id,'backup_expiry',true,'evd_tombreceipt_assurance_backup','actor_tombreceipt_test_0001');

  SELECT * INTO v_enqueue
  FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
  IF v_enqueue.outbox_id IS NULL OR v_enqueue.duplicate THEN
    RAISE EXCEPTION 'evidence-gated tombstone task was not enqueued';
  END IF;

  -- Drain the four prerequisite evidence-gathering jobs with synthetic leases.
  FOR v_index IN 1..4 LOOP
    SELECT * INTO v_claim
    FROM public.claim_account_closure_outbox_for_closure_v1(
      v_request.closure_id,v_worker_ref,120
    );
    IF v_claim.outbox_id IS NULL
      OR v_claim.destination NOT IN (
        'paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory'
      ) THEN
      RAISE EXCEPTION 'expected prerequisite evidence task before tombstone, got %',v_claim.destination;
    END IF;
    PERFORM public.settle_account_closure_outbox_v1(
      v_claim.outbox_id,v_claim.version,v_worker_ref,'processed',NULL,NULL
    );
  END LOOP;

  SELECT * INTO v_claim
  FROM public.claim_account_closure_outbox_for_closure_v1(
    v_request.closure_id,v_worker_ref,120
  );
  IF v_claim.outbox_id IS DISTINCT FROM v_enqueue.outbox_id
    OR v_claim.destination<>'tombstone_publish' THEN
    RAISE EXCEPTION 'gated tombstone outbox task was not claimed after dependencies';
  END IF;

  SELECT * INTO v_payload
  FROM public.get_account_closure_tombstone_publish_payload_v1(
    v_request.closure_id,v_claim.outbox_id,v_worker_ref,v_claim.version
  );
  IF v_payload.subject_ref IS NULL
    OR v_payload.closure_version IS NULL
    OR v_payload.payload_sha256 IS NULL
    OR jsonb_array_length(v_payload.payload_body->'categoryDispositions')<>22 THEN
    RAISE EXCEPTION 'leased tombstone payload read-back failed';
  END IF;

  SELECT * INTO v_context
  FROM public.get_account_closure_tombstone_context_v1(v_request.closure_id);
  IF v_context.subject_ref IS DISTINCT FROM v_payload.subject_ref THEN
    RAISE EXCEPTION 'tombstone payload subject differs from lifecycle context';
  END IF;

  v_evidence_body := jsonb_build_object(
    'provider','aws-s3-object-lock',
    'scope','synthetic-staging-only',
    'region','us-west-2',
    'bucketName','einsteinminds-r42-recovery-809379394707-us-west-2',
    'objectKey','staging/tombstones/'||v_tombstone_ref||'.json',
    'objectVersionId','version-synth-tombreceipt-0001',
    'encryptionAlgorithm','AES-256-GCM',
    'encryptionKeyRef','arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c',
    'ciphertextSha256',repeat('a',64),
    'envelopeSha256',repeat('b',64),
    'objectSha256',repeat('c',64),
    'payloadSha256',v_payload.payload_sha256,
    'immutableStorageVerified',true,
    'readbackVerified',true,
    'objectLockMode','COMPLIANCE',
    'retentionUntil',v_payload.payload_body->>'requiredRetentionUntil',
    'categoryCount',22,
    'personalDataFieldsStored',0,
    'providerCalls',0,
    'authDeletionCalls',0,
    'duplicate',false,
    'closureRef',v_request.closure_id,
    'subjectRef',v_payload.subject_ref,
    'tombstoneRef',v_tombstone_ref,
    'requestId','req_synth_tombreceipt_0001'
  );

  -- A mismatched lease owner cannot record any receipt or settle the task.
  BEGIN
    PERFORM * FROM public.complete_account_closure_tombstone_publish_v1(
      v_request.closure_id,v_claim.outbox_id,v_claim.version,
      'worker_wrong_tombreceipt_0002',v_payload.subject_ref,
      v_tombstone_ref,v_evidence_body
    );
    RAISE EXCEPTION 'wrong worker unexpectedly completed tombstone publication';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    NULL;
  END;

  -- Invalid Object Lock mode fails before any evidence or sidecar is written.
  BEGIN
    PERFORM * FROM public.complete_account_closure_tombstone_publish_v1(
      v_request.closure_id,v_claim.outbox_id,v_claim.version,v_worker_ref,
      v_payload.subject_ref,v_tombstone_ref,
      jsonb_set(v_evidence_body,'{objectLockMode}','"GOVERNANCE"'::jsonb)
    );
    RAISE EXCEPTION 'non-COMPLIANCE receipt unexpectedly passed';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_execution_evidence e
  WHERE e.outbox_id=v_claim.outbox_id;
  IF v_count<>0 THEN
    RAISE EXCEPTION 'failed receipt checks wrote execution evidence';
  END IF;

  SELECT * INTO v_result
  FROM public.complete_account_closure_tombstone_publish_v1(
    v_request.closure_id,v_claim.outbox_id,v_claim.version,v_worker_ref,
    v_payload.subject_ref,v_tombstone_ref,v_evidence_body
  );
  IF v_result.evidence_ref IS NULL OR v_result.evidence_sha256 IS NULL
    OR v_result.tombstone_ref IS DISTINCT FROM v_tombstone_ref
    OR v_result.verified IS DISTINCT FROM true OR v_result.duplicate THEN
    RAISE EXCEPTION 'atomic tombstone receipt persistence failed';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_execution_evidence e
  WHERE e.outbox_id=v_claim.outbox_id
    AND e.evidence_kind='aws_tombstone_published_verified';
  IF v_count<>1 THEN
    RAISE EXCEPTION 'expected one immutable AWS execution-evidence row, got %',v_count;
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_tombstone_sidecars s
  WHERE s.tombstone_ref=v_tombstone_ref
    AND s.evidence_ref=v_result.evidence_ref
    AND s.immutable_storage_verified=true
    AND s.readback_verified=true
    AND s.verified_at IS NOT NULL;
  IF v_count<>1 THEN
    RAISE EXCEPTION 'verified tombstone sidecar was not persisted exactly once';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_outbox o
  WHERE o.outbox_id=v_claim.outbox_id
    AND o.state='processed'
    AND o.lease_owner IS NULL
    AND o.lease_expires_at IS NULL;
  IF v_count<>1 THEN
    RAISE EXCEPTION 'outbox lease did not settle atomically with sidecar';
  END IF;

  -- Simulate a lost HTTP response: the same AWS receipt (duplicate flag may
  -- change on S3 replay) returns the original database evidence without
  -- writing a second row or changing the settled outbox task.
  SELECT * INTO v_replay
  FROM public.complete_account_closure_tombstone_publish_v1(
    v_request.closure_id,v_claim.outbox_id,v_claim.version,v_worker_ref,
    v_payload.subject_ref,v_tombstone_ref,
    jsonb_set(v_evidence_body,'{duplicate}','true'::jsonb)
  );
  IF v_replay.evidence_ref IS DISTINCT FROM v_result.evidence_ref
    OR v_replay.evidence_sha256 IS DISTINCT FROM v_result.evidence_sha256
    OR v_replay.verified IS DISTINCT FROM true
    OR v_replay.duplicate IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'atomic tombstone receipt retry was not idempotent';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_execution_evidence e
  WHERE e.outbox_id=v_claim.outbox_id
    AND e.evidence_kind='aws_tombstone_published_verified';
  IF v_count<>1 THEN
    RAISE EXCEPTION 'idempotent receipt retry created duplicate evidence';
  END IF;

  IF has_function_privilege('anon','public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)','EXECUTE')
    OR has_function_privilege('authenticated','public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)','EXECUTE') THEN
    RAISE EXCEPTION 'tombstone payload RPC ACL is not service-role-only';
  END IF;
  IF has_function_privilege('anon','public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'atomic tombstone receipt RPC ACL is not service-role-only';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid='public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)'::regprocedure)
    OR (SELECT prosecdef FROM pg_proc WHERE oid='public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)'::regprocedure) THEN
    RAISE EXCEPTION 'tombstone payload and completion RPCs must remain SECURITY INVOKER';
  END IF;
END
$test$;

RESET ROLE;
ROLLBACK;

SELECT 'PASS: exact live lease, AWS Object Lock receipt, immutable evidence, sidecar and outbox settlement are atomic; invalid receipts fail closed and committed retries are idempotent.' AS result;
