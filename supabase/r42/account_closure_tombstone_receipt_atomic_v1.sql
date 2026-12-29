-- Atomically persist the verified AWS tombstone receipt and settle its exact outbox lease.
-- Additive Acceptance/staging migration only. No provider deletion or Auth deletion occurs here.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_account_closure_tombstone_publish_payload_v1(
  p_closure_id text,
  p_outbox_id text,
  p_worker_ref text,
  p_expected_version bigint
)
RETURNS TABLE(
  subject_ref text,
  closure_version bigint,
  payload_body jsonb,
  payload_sha256 text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_outbox private.account_closure_outbox%rowtype;
  v_closure private.account_closure_operations%rowtype;
  v_payload private.account_closure_work_payloads%rowtype;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_outbox_id IS NULL OR p_outbox_id !~ '^out_[A-Za-z0-9_-]{12,96}$'
    OR p_worker_ref IS NULL OR p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_tombstone_lease_context';
  END IF;

  SELECT * INTO v_outbox
  FROM private.account_closure_outbox o
  WHERE o.outbox_id=p_outbox_id
    AND o.closure_id=p_closure_id
    AND o.destination='tombstone_publish'
  FOR UPDATE;
  IF NOT FOUND OR v_outbox.state<>'leased'
    OR v_outbox.version<>p_expected_version
    OR v_outbox.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_outbox.lease_expires_at IS NULL
    OR v_outbox.lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='outbox_lease_not_owned_or_expired';
  END IF;

  SELECT * INTO v_closure
  FROM private.account_closure_operations c
  WHERE c.closure_id=p_closure_id
    AND c.subject_ref=v_outbox.subject_ref
    AND c.state='backup_expiry_pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_closure_not_ready';
  END IF;

  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads p
  WHERE p.payload_ref=v_outbox.payload_ref
    AND p.closure_id=p_closure_id
    AND p.destination='tombstone_publish'
    AND p.category_key='auth_identity';
  IF NOT FOUND
    OR v_payload.payload_sha256 IS DISTINCT FROM
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex')
    OR v_payload.payload_body->>'closureId' IS DISTINCT FROM p_closure_id
    OR v_payload.payload_body->>'destination' IS DISTINCT FROM 'tombstone_publish'
    OR v_payload.payload_body->>'scope' IS DISTINCT FROM 'synthetic-staging-only'
    OR jsonb_typeof(v_payload.payload_body->'categoryDispositions') IS DISTINCT FROM 'array'
    OR jsonb_array_length(v_payload.payload_body->'categoryDispositions')<>22
    OR jsonb_typeof(v_payload.payload_body->'backupSnapshotRefs') IS DISTINCT FROM 'array'
    OR nullif(v_payload.payload_body->>'backupInventoryEvidenceRef','') IS NULL
    OR nullif(v_payload.payload_body->>'requiredRetentionUntil','') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='immutable_tombstone_work_payload_required';
  END IF;

  subject_ref:=v_outbox.subject_ref;
  closure_version:=v_closure.version;
  payload_body:=v_payload.payload_body;
  payload_sha256:=v_payload.payload_sha256;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_account_closure_tombstone_publish_v1(
  p_closure_id text,
  p_outbox_id text,
  p_expected_version bigint,
  p_worker_ref text,
  p_subject_ref text,
  p_tombstone_ref text,
  p_evidence_body jsonb
)
RETURNS TABLE(
  evidence_ref text,
  evidence_sha256 text,
  tombstone_ref text,
  verified boolean,
  duplicate boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_outbox private.account_closure_outbox%rowtype;
  v_context record;
  v_evidence record;
  v_sidecar record;
  v_leased_count integer;
  v_retention timestamptz;
  v_expected_object_key text;
  v_external_object_ref text;
  v_recorded record;
  v_sidecar_result record;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_outbox_id IS NULL OR p_outbox_id !~ '^out_[A-Za-z0-9_-]{12,96}$'
    OR p_worker_ref IS NULL OR p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_body IS NULL OR jsonb_typeof(p_evidence_body)<>'object'
    OR (SELECT count(*) FROM jsonb_object_keys(p_evidence_body))<>24
    OR EXISTS (
      SELECT 1
      FROM jsonb_object_keys(p_evidence_body) AS k(key)
      WHERE k.key NOT IN (
        'provider','scope','region','bucketName','objectKey','objectVersionId',
        'encryptionAlgorithm','encryptionKeyRef','ciphertextSha256','envelopeSha256',
        'objectSha256','immutableStorageVerified','readbackVerified','objectLockMode',
        'retentionUntil','categoryCount','personalDataFieldsStored','providerCalls',
        'authDeletionCalls','duplicate','closureRef','subjectRef','tombstoneRef','requestId'
      )
    ) THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_verified_tombstone_receipt';
  END IF;

  IF p_evidence_body->>'provider' IS DISTINCT FROM 'aws-s3-object-lock'
    OR p_evidence_body->>'scope' IS DISTINCT FROM 'synthetic-staging-only'
    OR p_evidence_body->>'region' IS DISTINCT FROM 'us-west-2'
    OR p_evidence_body->>'bucketName' IS DISTINCT FROM 'einsteinminds-r42-recovery-809379394707-us-west-2'
    OR p_evidence_body->>'encryptionAlgorithm' IS DISTINCT FROM 'AES-256-GCM'
    OR p_evidence_body->>'encryptionKeyRef' IS DISTINCT FROM
      'arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c'
    OR p_evidence_body->>'objectLockMode' IS DISTINCT FROM 'COMPLIANCE'
    OR p_evidence_body->'immutableStorageVerified' IS DISTINCT FROM 'true'::jsonb
    OR p_evidence_body->'readbackVerified' IS DISTINCT FROM 'true'::jsonb
    OR p_evidence_body->'duplicate' IS DISTINCT FROM 'false'::jsonb
      AND p_evidence_body->'duplicate' IS DISTINCT FROM 'true'::jsonb
    OR p_evidence_body->>'categoryCount' IS DISTINCT FROM '22'
    OR p_evidence_body->>'personalDataFieldsStored' IS DISTINCT FROM '0'
    OR p_evidence_body->>'providerCalls' IS DISTINCT FROM '0'
    OR p_evidence_body->>'authDeletionCalls' IS DISTINCT FROM '0'
    OR p_evidence_body->>'closureRef' IS DISTINCT FROM p_closure_id
    OR p_evidence_body->>'subjectRef' IS DISTINCT FROM p_subject_ref
    OR p_evidence_body->>'tombstoneRef' IS DISTINCT FROM p_tombstone_ref
    OR p_evidence_body->>'requestId' IS NULL
    OR p_evidence_body->>'requestId' !~ '^req_synth_[A-Za-z0-9_-]{12,96}
    OR p_evidence_body->>'objectVersionId' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,255}$'
    OR p_evidence_body->>'ciphertextSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'envelopeSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'objectSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'retentionUntil' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_aws_tombstone_receipt_required';
  END IF;

  v_expected_object_key := 'staging/tombstones/' || p_tombstone_ref || '.json';
  IF p_evidence_body->>'objectKey' IS DISTINCT FROM v_expected_object_key THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_object_key_mismatch';
  END IF;

  v_retention := (p_evidence_body->>'retentionUntil')::timestamptz;

  SELECT * INTO v_outbox
  FROM private.account_closure_outbox o
  WHERE o.outbox_id=p_outbox_id
    AND o.closure_id=p_closure_id
    AND o.destination='tombstone_publish'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_outbox_task_not_found';
  END IF;

  -- Lost HTTP responses may retry after the DB transaction committed. Accept
  -- only the exact previously persisted receipt/sidecar tuple; never write a
  -- second evidence row or settle a different task.
  IF v_outbox.state='processed' THEN
    SELECT e.evidence_ref,e.evidence_sha256,s.verified_at,
           s.immutable_storage_verified,s.readback_verified
    INTO v_evidence
    FROM private.account_closure_execution_evidence e
    JOIN private.account_closure_tombstone_sidecars s
      ON s.evidence_ref=e.evidence_ref
    WHERE e.outbox_id=p_outbox_id
      AND e.closure_id=p_closure_id
      AND e.destination='tombstone_publish'
      AND e.evidence_kind='aws_tombstone_published_verified'
      AND s.tombstone_ref=p_tombstone_ref
      AND s.subject_ref=p_subject_ref
      AND e.evidence_body-'duplicate'=p_evidence_body-'duplicate'
    ORDER BY e.created_at DESC
    LIMIT 1;
    IF NOT FOUND OR v_evidence.verified_at IS NULL
      OR v_evidence.immutable_storage_verified IS DISTINCT FROM true
      OR v_evidence.readback_verified IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='tombstone_receipt_idempotency_conflict';
    END IF;
    evidence_ref:=v_evidence.evidence_ref;
    evidence_sha256:=v_evidence.evidence_sha256;
    tombstone_ref:=p_tombstone_ref;
    verified:=true;
    duplicate:=true;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_outbox.state<>'leased'
    OR v_outbox.version<>p_expected_version
    OR v_outbox.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_outbox.lease_expires_at IS NULL
    OR v_outbox.lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='outbox_lease_not_owned_or_expired';
  END IF;

  SELECT count(*)::integer INTO v_leased_count
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id
    AND o.destination='tombstone_publish'
    AND o.state='leased';
  IF v_leased_count<>1 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='single_leased_tombstone_task_required';
  END IF;

  SELECT * INTO v_context
  FROM public.get_account_closure_tombstone_context_v1(p_closure_id);
  IF NOT FOUND OR v_context.subject_ref IS DISTINCT FROM p_subject_ref THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='synthetic_tombstone_context_not_found';
  END IF;
  IF v_retention < v_context.required_retention_until THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_retention_below_required_horizon';
  END IF;

  v_external_object_ref :=
    (p_evidence_body->>'objectKey') || ':' || (p_evidence_body->>'objectVersionId');

  SELECT * INTO v_recorded
  FROM public.record_account_closure_execution_evidence_v1(
    p_closure_id,
    p_outbox_id,
    'tombstone_publish',
    'aws_tombstone_published_verified',
    p_evidence_body
  );
  IF NOT FOUND OR v_recorded.evidence_ref IS NULL OR v_recorded.evidence_sha256 IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_execution_evidence_write_failed';
  END IF;

  SELECT * INTO v_sidecar_result
  FROM public.record_account_closure_tombstone_sidecar_v1(
    p_closure_id,
    p_subject_ref,
    p_tombstone_ref,
    p_evidence_body->>'bucketName',
    v_external_object_ref,
    p_evidence_body->>'encryptionKeyRef',
    p_evidence_body->>'ciphertextSha256',
    p_evidence_body->>'envelopeSha256',
    v_retention,
    v_recorded.evidence_ref
  );
  IF NOT FOUND OR v_sidecar_result.tombstone_ref IS DISTINCT FROM p_tombstone_ref
    OR v_sidecar_result.verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_sidecar_write_not_verified';
  END IF;

  PERFORM public.settle_account_closure_outbox_v1(
    p_outbox_id,
    p_expected_version,
    p_worker_ref,
    'processed',
    NULL,
    NULL
  );

  evidence_ref:=v_recorded.evidence_ref;
  evidence_sha256:=v_recorded.evidence_sha256;
  tombstone_ref:=p_tombstone_ref;
  verified:=true;
  duplicate:=false;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)
  TO service_role;

REVOKE ALL ON FUNCTION public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)
  TO service_role;

COMMIT;

    OR p_evidence_body->>'objectVersionId' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,255}$'
    OR p_evidence_body->>'ciphertextSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'envelopeSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'objectSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'retentionUntil' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_aws_tombstone_receipt_required';
  END IF;

  v_expected_object_key := 'staging/tombstones/' || p_tombstone_ref || '.json';
  IF p_evidence_body->>'objectKey' IS DISTINCT FROM v_expected_object_key THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_object_key_mismatch';
  END IF;

  v_retention := (p_evidence_body->>'retentionUntil')::timestamptz;

  SELECT * INTO v_outbox
  FROM private.account_closure_outbox o
  WHERE o.outbox_id=p_outbox_id
    AND o.closure_id=p_closure_id
    AND o.destination='tombstone_publish'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_outbox_task_not_found';
  END IF;

  -- Lost HTTP responses may retry after the DB transaction committed. Accept
  -- only the exact previously persisted receipt/sidecar tuple; never write a
  -- second evidence row or settle a different task.
  IF v_outbox.state='processed' THEN
    SELECT e.evidence_ref,e.evidence_sha256,s.verified_at,
           s.immutable_storage_verified,s.readback_verified
    INTO v_evidence
    FROM private.account_closure_execution_evidence e
    JOIN private.account_closure_tombstone_sidecars s
      ON s.evidence_ref=e.evidence_ref
    WHERE e.outbox_id=p_outbox_id
      AND e.closure_id=p_closure_id
      AND e.destination='tombstone_publish'
      AND e.evidence_kind='aws_tombstone_published_verified'
      AND s.tombstone_ref=p_tombstone_ref
      AND s.subject_ref=p_subject_ref
      AND e.evidence_body-'duplicate'=p_evidence_body-'duplicate'
    ORDER BY e.created_at DESC
    LIMIT 1;
    IF NOT FOUND OR v_evidence.verified_at IS NULL
      OR v_evidence.immutable_storage_verified IS DISTINCT FROM true
      OR v_evidence.readback_verified IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='tombstone_receipt_idempotency_conflict';
    END IF;
    evidence_ref:=v_evidence.evidence_ref;
    evidence_sha256:=v_evidence.evidence_sha256;
    tombstone_ref:=p_tombstone_ref;
    verified:=true;
    duplicate:=true;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_outbox.state<>'leased'
    OR v_outbox.version<>p_expected_version
    OR v_outbox.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_outbox.lease_expires_at IS NULL
    OR v_outbox.lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='outbox_lease_not_owned_or_expired';
  END IF;

  SELECT count(*)::integer INTO v_leased_count
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id
    AND o.destination='tombstone_publish'
    AND o.state='leased';
  IF v_leased_count<>1 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='single_leased_tombstone_task_required';
  END IF;

  SELECT * INTO v_context
  FROM public.get_account_closure_tombstone_context_v1(p_closure_id);
  IF NOT FOUND OR v_context.subject_ref IS DISTINCT FROM p_subject_ref THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='synthetic_tombstone_context_not_found';
  END IF;
  IF v_retention < v_context.required_retention_until THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_retention_below_required_horizon';
  END IF;

  v_external_object_ref :=
    (p_evidence_body->>'objectKey') || ':' || (p_evidence_body->>'objectVersionId');

  SELECT * INTO v_recorded
  FROM public.record_account_closure_execution_evidence_v1(
    p_closure_id,
    p_outbox_id,
    'tombstone_publish',
    'aws_tombstone_published_verified',
    p_evidence_body
  );
  IF NOT FOUND OR v_recorded.evidence_ref IS NULL OR v_recorded.evidence_sha256 IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_execution_evidence_write_failed';
  END IF;

  SELECT * INTO v_sidecar_result
  FROM public.record_account_closure_tombstone_sidecar_v1(
    p_closure_id,
    p_subject_ref,
    p_tombstone_ref,
    p_evidence_body->>'bucketName',
    v_external_object_ref,
    p_evidence_body->>'encryptionKeyRef',
    p_evidence_body->>'ciphertextSha256',
    p_evidence_body->>'envelopeSha256',
    v_retention,
    v_recorded.evidence_ref
  );
  IF NOT FOUND OR v_sidecar_result.tombstone_ref IS DISTINCT FROM p_tombstone_ref
    OR v_sidecar_result.verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_sidecar_write_not_verified';
  END IF;

  PERFORM public.settle_account_closure_outbox_v1(
    p_outbox_id,
    p_expected_version,
    p_worker_ref,
    'processed',
    NULL,
    NULL
  );

  evidence_ref:=v_recorded.evidence_ref;
  evidence_sha256:=v_recorded.evidence_sha256;
  tombstone_ref:=p_tombstone_ref;
  verified:=true;
  duplicate:=false;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_account_closure_tombstone_publish_payload_v1(text,text,text,bigint)
  TO service_role;

REVOKE ALL ON FUNCTION public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_account_closure_tombstone_publish_v1(text,text,bigint,text,text,text,jsonb)
  TO service_role;

COMMIT;
