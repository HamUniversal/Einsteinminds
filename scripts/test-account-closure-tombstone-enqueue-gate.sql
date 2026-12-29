-- Synthetic-only tests for delayed, evidence-gated tombstone publication.
-- All Auth identities, closure records, evidence and outbox jobs are rolled back.
BEGIN;

INSERT INTO auth.users(id,email,email_confirmed_at,created_at,updated_at)
VALUES (
  '9a000000-0000-4000-8000-000000000093',
  'tombstone-gate-synthetic@example.invalid',
  clock_timestamp(),
  clock_timestamp(),
  clock_timestamp()
);

SET LOCAL ROLE service_role;

DO $test$
DECLARE
  v_user_id uuid := '9a000000-0000-4000-8000-000000000093';
  v_request record;
  v_initial_enqueue record;
  v_duplicate_initial record;
  v_transition record;
  v_tombstone record;
  v_duplicate_tombstone record;
  v_category record;
  v_state text;
  v_expected_version bigint;
  v_index integer := 0;
  v_message text;
  v_count integer;
  v_payload private.account_closure_work_payloads%rowtype;
  v_snapshot_ref text := 'snap_tombgate_snapshot_0001';
  v_actor_ref text := 'actor_tombgate_test_actor_0001';
BEGIN
  SELECT * INTO v_request
  FROM public.create_account_closure_request_v1(v_user_id,repeat('9',64));
  IF v_request.closure_id IS NULL OR v_request.lifecycle_state<>'requested' THEN
    RAISE EXCEPTION 'synthetic request intake failed';
  END IF;

  SELECT * INTO v_initial_enqueue
  FROM public.enqueue_account_closure_workflow_v1(v_request.closure_id);
  IF v_initial_enqueue.enqueued<>4 OR v_initial_enqueue.duplicate THEN
    RAISE EXCEPTION 'initial workflow must enqueue exactly four evidence-gathering tasks';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_outbox o
  WHERE o.closure_id=v_request.closure_id AND o.destination='tombstone_publish';
  IF v_count<>0 THEN
    RAISE EXCEPTION 'initial request intake created a premature tombstone task';
  END IF;

  SELECT * INTO v_duplicate_initial
  FROM public.enqueue_account_closure_workflow_v1(v_request.closure_id);
  IF v_duplicate_initial.enqueued<>0 OR NOT v_duplicate_initial.duplicate THEN
    RAISE EXCEPTION 'initial evidence gathering enqueue was not idempotent';
  END IF;

  BEGIN
    PERFORM * FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
    RAISE EXCEPTION 'tombstone task was queued before lifecycle reached backup expiry';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'tombstone_enqueue_requires_backup_expiry_pending' THEN RAISE; END IF;
  END;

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
      'evt_tombgate_stage_'||lpad(v_index::text,2,'0'),
      v_state,
      v_actor_ref,
      'evd_tombgate_stage_'||lpad(v_index::text,2,'0'),
      NULL,NULL,NULL
    );
    IF NOT v_transition.applied OR v_transition.current_state<>v_state THEN
      RAISE EXCEPTION 'lifecycle transition failed at %',v_state;
    END IF;
    v_expected_version := v_transition.current_version;
  END LOOP;

  BEGIN
    PERFORM * FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
    RAISE EXCEPTION 'tombstone task accepted incomplete 22-category dispositions';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'tombstone_category_dispositions_incomplete' THEN RAISE; END IF;
  END;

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
        'evt_tombgate_category_'||md5(v_category.category_key),
        'retained',
        v_actor_ref,
        'evd_tombgate_category_'||md5(v_category.category_key),
        'provider_backup_expiry',
        clock_timestamp()+interval '120 days'
      );
    ELSE
      PERFORM * FROM public.set_account_closure_disposition_v1(
        v_request.closure_id,
        v_category.category_key,
        1,
        'evt_tombgate_category_'||md5(v_category.category_key),
        'completed',
        v_actor_ref,
        'evd_tombgate_category_'||md5(v_category.category_key),
        NULL,NULL
      );
    END IF;
  END LOOP;

  BEGIN
    PERFORM * FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
    RAISE EXCEPTION 'tombstone task accepted a missing backup inventory';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'tombstone_backup_inventory_incomplete' THEN RAISE; END IF;
  END;

  INSERT INTO private.account_closure_backup_inventories(
    closure_id,inventory_complete,no_preclosure_backups_attested,
    inventory_evidence_ref,inventoried_at,actor_ref
  ) VALUES (
    v_request.closure_id,false,false,NULL,NULL,NULL
  );

  BEGIN
    PERFORM * FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
    RAISE EXCEPTION 'tombstone task accepted incomplete backup inventory';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'tombstone_backup_inventory_incomplete' THEN RAISE; END IF;
  END;

  UPDATE private.account_closure_backup_inventories
  SET inventory_complete=true,
      inventory_evidence_ref='evd_tombgate_inventory_0001',
      inventoried_at=clock_timestamp(),
      actor_ref=v_actor_ref
  WHERE closure_id=v_request.closure_id;

  -- An unverified snapshot must fail the gate. The exception block rolls back
  -- this deliberately incomplete synthetic snapshot fixture.
  BEGIN
    INSERT INTO private.account_closure_backup_snapshots(
      snapshot_ref,closure_id,provider_code,snapshot_created_at,expires_at,
      expiry_verified,evidence_ref
    ) VALUES (
      'snap_tombgate_unverified_0001',v_request.closure_id,'supabase',
      clock_timestamp(),clock_timestamp()+interval '60 days',false,NULL
    );
    PERFORM * FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
    RAISE EXCEPTION 'tombstone task accepted an unverified backup expiry';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'tombstone_backup_expiry_unverified' THEN RAISE; END IF;
  END;

  INSERT INTO private.account_closure_backup_snapshots(
    snapshot_ref,closure_id,provider_code,snapshot_created_at,expires_at,
    expiry_verified,evidence_ref
  ) VALUES (
    v_snapshot_ref,v_request.closure_id,'supabase',
    clock_timestamp(),clock_timestamp()+interval '60 days',true,
    'evd_tombgate_snapshot_expiry_0001'
  );

  BEGIN
    PERFORM * FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
    RAISE EXCEPTION 'tombstone task accepted missing prepublication assurance';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'tombstone_prepublication_assurance_incomplete' THEN RAISE; END IF;
  END;

  INSERT INTO private.account_closure_assurance_evidence(
    closure_id,assurance_key,verified,evidence_ref,actor_ref
  ) VALUES
    (v_request.closure_id,'primary_data_disposition',true,'evd_tombgate_assurance_primary_0001',v_actor_ref),
    (v_request.closure_id,'provider_disposition',true,'evd_tombgate_assurance_provider_0001',v_actor_ref),
    (v_request.closure_id,'log_disposition',true,'evd_tombgate_assurance_logs_0001',v_actor_ref),
    (v_request.closure_id,'backup_expiry',true,'evd_tombgate_assurance_backup_0001',v_actor_ref);

  SELECT * INTO v_tombstone
  FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
  IF v_tombstone.outbox_id IS NULL OR v_tombstone.duplicate THEN
    RAISE EXCEPTION 'verified tombstone task could not be enqueued';
  END IF;

  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads p
  WHERE p.closure_id=v_request.closure_id AND p.destination='tombstone_publish';
  IF NOT FOUND
    OR v_payload.payload_sha256 <>
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex')
    OR jsonb_array_length(v_payload.payload_body->'categoryDispositions')<>22
    OR jsonb_array_length(v_payload.payload_body->'backupSnapshotRefs')<>1
    OR v_payload.payload_body->>'backupInventoryEvidenceRef'<>'evd_tombgate_inventory_0001'
    OR v_payload.payload_body->>'scope'<>'synthetic-staging-only'
    OR v_payload.payload_body->>'requiredRetentionUntil' IS NULL THEN
    RAISE EXCEPTION 'tombstone work payload is incomplete or not hash-bound';
  END IF;

  SELECT * INTO v_duplicate_tombstone
  FROM public.enqueue_account_closure_tombstone_task_v1(v_request.closure_id);
  IF v_duplicate_tombstone.outbox_id<>v_tombstone.outbox_id OR NOT v_duplicate_tombstone.duplicate THEN
    RAISE EXCEPTION 'tombstone task enqueue was not idempotent';
  END IF;

  BEGIN
    PERFORM * FROM public.enqueue_account_closure_task_v1(
      v_request.closure_id,'auth_identity','tombstone_publish',repeat('a',64),
      'wrk_tombgate_generic_bypass_0001',5
    );
    RAISE EXCEPTION 'generic task enqueue bypassed the tombstone evidence gate';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    GET STACKED DIAGNOSTICS v_message=MESSAGE_TEXT;
    IF v_message<>'invalid_closure_outbox_task' THEN RAISE; END IF;
  END;

  SELECT count(*)::integer INTO v_count
  FROM private.account_closure_outbox o
  WHERE o.closure_id=v_request.closure_id AND o.destination='tombstone_publish';
  IF v_count<>1 THEN
    RAISE EXCEPTION 'expected exactly one gated tombstone task, got %',v_count;
  END IF;

  IF has_function_privilege('anon','public.enqueue_account_closure_tombstone_task_v1(text)','EXECUTE')
    OR has_function_privilege('authenticated','public.enqueue_account_closure_tombstone_task_v1(text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.enqueue_account_closure_tombstone_task_v1(text)','EXECUTE') THEN
    RAISE EXCEPTION 'tombstone enqueue RPC ACL is not service-role-only';
  END IF;
END
$test$;

RESET ROLE;
ROLLBACK;

SELECT 'PASS: tombstone publication is absent from initial intake, gated by all 22 dispositions, verified backup inventory/expiry and four prepublication assurances, hash-bound and idempotent; generic enqueue cannot bypass the gate.' AS result;
