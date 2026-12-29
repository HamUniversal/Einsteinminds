-- Atomically persist the verified AWS tombstone receipt and settle its exact outbox lease.
-- Additive Acceptance/staging migration only. No provider deletion or Auth deletion occurs here.
BEGIN;

-- Align sidecar storage constraints with the actual pinned AWS KMS key ARN and bounded object version reference.
-- The old key-ref regex rejected ARN slashes, while the old {2,511} quantifier is not portable in PostgreSQL regex.
ALTER TABLE private.account_closure_tombstone_sidecars
  DROP CONSTRAINT IF EXISTS account_closure_tombstone_sidecars_encryption_key_ref_check,
  DROP CONSTRAINT IF EXISTS account_closure_tombstone_sidecars_external_object_ref_check;

ALTER TABLE private.account_closure_tombstone_sidecars
  ADD CONSTRAINT account_closure_tombstone_sidecars_encryption_key_ref_check
    CHECK (encryption_key_ref =
      'arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c'),
  ADD CONSTRAINT account_closure_tombstone_sidecars_external_object_ref_check
    CHECK (
      char_length(external_object_ref) BETWEEN 3 AND 512
      AND external_object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]*$'
    );

-- Canonicalize the backup-expiry horizon to the millisecond precision used by the v2 envelope.
-- Without this, to_char(..., 'MS') can round down by microseconds and falsely reject an exact payload receipt.
CREATE OR REPLACE FUNCTION public.get_account_closure_tombstone_context_v1(
  p_closure_id text
)
RETURNS TABLE(
  subject_ref text,
  closure_version bigint,
  requested_at timestamptz,
  required_retention_until timestamptz
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    o.subject_ref,
    o.version,
    o.requested_at,
    date_trunc('milliseconds',
      greatest(coalesce(max(s.expires_at), o.requested_at), o.requested_at)
        + interval '30 days'
    )
  FROM private.account_closure_operations o
  JOIN private.account_subject_refs sref
    ON sref.subject_ref = o.subject_ref
  JOIN auth.users u
    ON u.id = sref.auth_user_id
  LEFT JOIN private.account_closure_backup_snapshots s
    ON s.closure_id = o.closure_id
  WHERE o.closure_id = p_closure_id
    AND o.state IN (
      'requested','verified','activity_frozen','export_prepared',
      'billing_resolved','primary_data_disposition',
      'processor_disposition_pending','backup_expiry_pending'
    )
    AND sref.binding_state = 'active'
    AND sref.auth_user_id IS NOT NULL
    AND lower(coalesce(u.email, '')) LIKE '%@example.invalid'
    AND u.email_confirmed_at IS NOT NULL
  GROUP BY o.subject_ref, o.version, o.requested_at;
$function$;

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
  v_payload private.account_closure_work_payloads%rowtype;
  v_context record;
  v_evidence record;
  v_sidecar record;
  v_leased_count integer;
  v_retention timestamptz;
  v_expected_object_key text;
  v_external_object_ref text;
  v_recorded record;
  v_existing private.account_closure_tombstone_sidecars%rowtype;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_outbox_id IS NULL OR p_outbox_id !~ '^out_[A-Za-z0-9_-]{12,96}$'
    OR p_worker_ref IS NULL OR p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_body IS NULL OR jsonb_typeof(p_evidence_body)<>'object'
    OR (SELECT count(*) FROM jsonb_object_keys(p_evidence_body))<>25
    OR EXISTS (
      SELECT 1
      FROM jsonb_object_keys(p_evidence_body) AS k(key)
      WHERE k.key NOT IN (
        'provider','scope','region','bucketName','objectKey','objectVersionId',
        'encryptionAlgorithm','encryptionKeyRef','ciphertextSha256','envelopeSha256',
        'objectSha256','payloadSha256','immutableStorageVerified','readbackVerified','objectLockMode',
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
    OR p_evidence_body->>'requestId' !~ '^req_synth_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_body->>'objectVersionId' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,255}$'
    OR p_evidence_body->>'ciphertextSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'envelopeSha256' !~ '^[a-f0-9]{64}$'
    OR p_evidence_body->>'objectSha256' !~ '^[a-f0-9]{64} !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' THEN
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

  -- Bind the external receipt to the exact immutable work payload associated
  -- with this leased job. This prevents a valid AWS receipt for a caller-built
  -- envelope from being attached to a different closure task.
  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads p
  WHERE p.payload_ref=v_outbox.payload_ref
    AND p.closure_id=p_closure_id
    AND p.destination='tombstone_publish'
    AND p.category_key='auth_identity';
  IF NOT FOUND
    OR v_payload.payload_sha256 IS DISTINCT FROM p_evidence_body->>'payloadSha256'
    OR v_payload.payload_sha256 IS DISTINCT FROM
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex')
    OR v_payload.payload_body->>'closureId' IS DISTINCT FROM p_closure_id
    OR v_payload.payload_body->>'destination' IS DISTINCT FROM 'tombstone_publish'
    OR v_payload.payload_body->>'scope' IS DISTINCT FROM 'synthetic-staging-only'
    OR jsonb_typeof(v_payload.payload_body->'categoryDispositions') IS DISTINCT FROM 'array'
    OR jsonb_array_length(v_payload.payload_body->'categoryDispositions')<>22 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='immutable_tombstone_work_payload_mismatch';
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

  SELECT * INTO v_existing
  FROM private.account_closure_tombstone_sidecars s
  WHERE s.tombstone_ref=p_tombstone_ref;

  IF FOUND THEN
    IF v_existing.closure_id IS DISTINCT FROM p_closure_id
      OR v_existing.subject_ref IS DISTINCT FROM p_subject_ref
      OR v_existing.external_store_code IS DISTINCT FROM 'aws_s3_object_lock'
      OR v_existing.external_account_ref IS DISTINCT FROM p_evidence_body->>'bucketName'
      OR v_existing.external_object_ref IS DISTINCT FROM v_external_object_ref
      OR v_existing.encryption_algorithm IS DISTINCT FROM 'AES-256-GCM'
      OR v_existing.encryption_key_ref IS DISTINCT FROM p_evidence_body->>'encryptionKeyRef'
      OR v_existing.ciphertext_sha256 IS DISTINCT FROM p_evidence_body->>'ciphertextSha256'
      OR v_existing.envelope_sha256 IS DISTINCT FROM p_evidence_body->>'envelopeSha256'
      OR v_existing.immutable_storage_verified IS DISTINCT FROM true
      OR v_existing.readback_verified IS DISTINCT FROM true
      OR v_existing.retention_until IS DISTINCT FROM v_retention
      OR v_existing.verified_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='tombstone_sidecar_idempotency_conflict';
    END IF;

    SELECT e.evidence_ref,e.evidence_sha256
    INTO v_recorded
    FROM private.account_closure_execution_evidence e
    WHERE e.evidence_ref=v_existing.evidence_ref
      AND e.closure_id=p_closure_id
      AND e.outbox_id=p_outbox_id
      AND e.destination='tombstone_publish'
      AND e.evidence_kind='aws_tombstone_published_verified'
      AND e.evidence_body-'duplicate'=p_evidence_body-'duplicate';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='matching_tombstone_execution_evidence_required';
    END IF;
  ELSE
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

    INSERT INTO private.account_closure_tombstone_sidecars(
      tombstone_ref,closure_id,subject_ref,external_store_code,
      external_account_ref,external_object_ref,encryption_algorithm,
      encryption_key_ref,ciphertext_sha256,envelope_sha256,
      immutable_storage_verified,readback_verified,retention_until,
      evidence_ref,verified_at
    ) VALUES (
      p_tombstone_ref,p_closure_id,p_subject_ref,'aws_s3_object_lock',
      p_evidence_body->>'bucketName',v_external_object_ref,'AES-256-GCM',
      p_evidence_body->>'encryptionKeyRef',p_evidence_body->>'ciphertextSha256',
      p_evidence_body->>'envelopeSha256',true,true,v_retention,
      v_recorded.evidence_ref,clock_timestamp()
    );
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

    OR p_evidence_body->>'payloadSha256' IS NULL
    OR p_evidence_body->>'payloadSha256' !~ '^[a-f0-9]{64} !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' THEN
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

  -- Bind the external receipt to the exact immutable work payload associated
  -- with this leased job. This prevents a valid AWS receipt for a caller-built
  -- envelope from being attached to a different closure task.
  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads p
  WHERE p.payload_ref=v_outbox.payload_ref
    AND p.closure_id=p_closure_id
    AND p.destination='tombstone_publish'
    AND p.category_key='auth_identity';
  IF NOT FOUND
    OR v_payload.payload_sha256 IS DISTINCT FROM p_evidence_body->>'payloadSha256'
    OR v_payload.payload_sha256 IS DISTINCT FROM
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex')
    OR v_payload.payload_body->>'closureId' IS DISTINCT FROM p_closure_id
    OR v_payload.payload_body->>'destination' IS DISTINCT FROM 'tombstone_publish'
    OR v_payload.payload_body->>'scope' IS DISTINCT FROM 'synthetic-staging-only'
    OR jsonb_typeof(v_payload.payload_body->'categoryDispositions') IS DISTINCT FROM 'array'
    OR jsonb_array_length(v_payload.payload_body->'categoryDispositions')<>22 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='immutable_tombstone_work_payload_mismatch';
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

  SELECT * INTO v_existing
  FROM private.account_closure_tombstone_sidecars s
  WHERE s.tombstone_ref=p_tombstone_ref;

  IF FOUND THEN
    IF v_existing.closure_id IS DISTINCT FROM p_closure_id
      OR v_existing.subject_ref IS DISTINCT FROM p_subject_ref
      OR v_existing.external_store_code IS DISTINCT FROM 'aws_s3_object_lock'
      OR v_existing.external_account_ref IS DISTINCT FROM p_evidence_body->>'bucketName'
      OR v_existing.external_object_ref IS DISTINCT FROM v_external_object_ref
      OR v_existing.encryption_algorithm IS DISTINCT FROM 'AES-256-GCM'
      OR v_existing.encryption_key_ref IS DISTINCT FROM p_evidence_body->>'encryptionKeyRef'
      OR v_existing.ciphertext_sha256 IS DISTINCT FROM p_evidence_body->>'ciphertextSha256'
      OR v_existing.envelope_sha256 IS DISTINCT FROM p_evidence_body->>'envelopeSha256'
      OR v_existing.immutable_storage_verified IS DISTINCT FROM true
      OR v_existing.readback_verified IS DISTINCT FROM true
      OR v_existing.retention_until IS DISTINCT FROM v_retention
      OR v_existing.verified_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='tombstone_sidecar_idempotency_conflict';
    END IF;

    SELECT e.evidence_ref,e.evidence_sha256
    INTO v_recorded
    FROM private.account_closure_execution_evidence e
    WHERE e.evidence_ref=v_existing.evidence_ref
      AND e.closure_id=p_closure_id
      AND e.outbox_id=p_outbox_id
      AND e.destination='tombstone_publish'
      AND e.evidence_kind='aws_tombstone_published_verified'
      AND e.evidence_body-'duplicate'=p_evidence_body-'duplicate';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='matching_tombstone_execution_evidence_required';
    END IF;
  ELSE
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

    INSERT INTO private.account_closure_tombstone_sidecars(
      tombstone_ref,closure_id,subject_ref,external_store_code,
      external_account_ref,external_object_ref,encryption_algorithm,
      encryption_key_ref,ciphertext_sha256,envelope_sha256,
      immutable_storage_verified,readback_verified,retention_until,
      evidence_ref,verified_at
    ) VALUES (
      p_tombstone_ref,p_closure_id,p_subject_ref,'aws_s3_object_lock',
      p_evidence_body->>'bucketName',v_external_object_ref,'AES-256-GCM',
      p_evidence_body->>'encryptionKeyRef',p_evidence_body->>'ciphertextSha256',
      p_evidence_body->>'envelopeSha256',true,true,v_retention,
      v_recorded.evidence_ref,clock_timestamp()
    );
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

  -- Bind the external receipt to the exact immutable work payload associated
  -- with this leased job. This prevents a valid AWS receipt for a caller-built
  -- envelope from being attached to a different closure task.
  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads p
  WHERE p.payload_ref=v_outbox.payload_ref
    AND p.closure_id=p_closure_id
    AND p.destination='tombstone_publish'
    AND p.category_key='auth_identity';
  IF NOT FOUND
    OR v_payload.payload_sha256 IS DISTINCT FROM p_evidence_body->>'payloadSha256'
    OR v_payload.payload_sha256 IS DISTINCT FROM
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex')
    OR v_payload.payload_body->>'closureId' IS DISTINCT FROM p_closure_id
    OR v_payload.payload_body->>'destination' IS DISTINCT FROM 'tombstone_publish'
    OR v_payload.payload_body->>'scope' IS DISTINCT FROM 'synthetic-staging-only'
    OR jsonb_typeof(v_payload.payload_body->'categoryDispositions') IS DISTINCT FROM 'array'
    OR jsonb_array_length(v_payload.payload_body->'categoryDispositions')<>22 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='immutable_tombstone_work_payload_mismatch';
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

  SELECT * INTO v_existing
  FROM private.account_closure_tombstone_sidecars s
  WHERE s.tombstone_ref=p_tombstone_ref;

  IF FOUND THEN
    IF v_existing.closure_id IS DISTINCT FROM p_closure_id
      OR v_existing.subject_ref IS DISTINCT FROM p_subject_ref
      OR v_existing.external_store_code IS DISTINCT FROM 'aws_s3_object_lock'
      OR v_existing.external_account_ref IS DISTINCT FROM p_evidence_body->>'bucketName'
      OR v_existing.external_object_ref IS DISTINCT FROM v_external_object_ref
      OR v_existing.encryption_algorithm IS DISTINCT FROM 'AES-256-GCM'
      OR v_existing.encryption_key_ref IS DISTINCT FROM p_evidence_body->>'encryptionKeyRef'
      OR v_existing.ciphertext_sha256 IS DISTINCT FROM p_evidence_body->>'ciphertextSha256'
      OR v_existing.envelope_sha256 IS DISTINCT FROM p_evidence_body->>'envelopeSha256'
      OR v_existing.immutable_storage_verified IS DISTINCT FROM true
      OR v_existing.readback_verified IS DISTINCT FROM true
      OR v_existing.retention_until IS DISTINCT FROM v_retention
      OR v_existing.verified_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='tombstone_sidecar_idempotency_conflict';
    END IF;

    SELECT e.evidence_ref,e.evidence_sha256
    INTO v_recorded
    FROM private.account_closure_execution_evidence e
    WHERE e.evidence_ref=v_existing.evidence_ref
      AND e.closure_id=p_closure_id
      AND e.outbox_id=p_outbox_id
      AND e.destination='tombstone_publish'
      AND e.evidence_kind='aws_tombstone_published_verified'
      AND e.evidence_body-'duplicate'=p_evidence_body-'duplicate';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='matching_tombstone_execution_evidence_required';
    END IF;
  ELSE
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

    INSERT INTO private.account_closure_tombstone_sidecars(
      tombstone_ref,closure_id,subject_ref,external_store_code,
      external_account_ref,external_object_ref,encryption_algorithm,
      encryption_key_ref,ciphertext_sha256,envelope_sha256,
      immutable_storage_verified,readback_verified,retention_until,
      evidence_ref,verified_at
    ) VALUES (
      p_tombstone_ref,p_closure_id,p_subject_ref,'aws_s3_object_lock',
      p_evidence_body->>'bucketName',v_external_object_ref,'AES-256-GCM',
      p_evidence_body->>'encryptionKeyRef',p_evidence_body->>'ciphertextSha256',
      p_evidence_body->>'envelopeSha256',true,true,v_retention,
      v_recorded.evidence_ref,clock_timestamp()
    );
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
