-- R42 staging tombstone-sidecar trust boundary.
-- The AWS worker may only be recorded after Supabase verifies the hash-bound
-- evidence returned by an authenticated, read-back-verified Object Lock write.
BEGIN;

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
    greatest(coalesce(max(s.expires_at), o.requested_at), o.requested_at)
      + interval '30 days'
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

CREATE OR REPLACE FUNCTION public.record_account_closure_tombstone_sidecar_v1(
  p_closure_id text,
  p_subject_ref text,
  p_tombstone_ref text,
  p_external_account_ref text,
  p_external_object_ref text,
  p_encryption_key_ref text,
  p_ciphertext_sha256 text,
  p_envelope_sha256 text,
  p_retention_until timestamptz,
  p_evidence_ref text
)
RETURNS TABLE(tombstone_ref text, verified boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_context record;
  v_outbox private.account_closure_outbox%rowtype;
  v_evidence private.account_closure_execution_evidence%rowtype;
  v_existing private.account_closure_tombstone_sidecars%rowtype;
  v_object_key text;
  v_object_version_id text;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_external_account_ref IS NULL OR p_external_account_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    OR p_external_object_ref IS NULL OR p_external_object_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{2,511}$'
    OR p_encryption_key_ref IS NULL OR p_encryption_key_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    OR p_ciphertext_sha256 IS NULL OR p_ciphertext_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR p_retention_until IS NULL
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_sidecar_input';
  END IF;

  SELECT * INTO v_context
  FROM public.get_account_closure_tombstone_context_v1(p_closure_id);
  IF NOT FOUND OR v_context.subject_ref <> p_subject_ref THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'synthetic_tombstone_context_not_found';
  END IF;
  IF p_retention_until < v_context.required_retention_until THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'tombstone_retention_below_required_horizon';
  END IF;

  SELECT * INTO v_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id
    AND o.destination = 'tombstone_publish'
    AND o.state = 'leased'
  ORDER BY o.created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'leased_tombstone_outbox_task_required';
  END IF;

  SELECT * INTO v_evidence
  FROM private.account_closure_execution_evidence e
  WHERE e.evidence_ref = p_evidence_ref
    AND e.closure_id = p_closure_id
    AND e.outbox_id = v_outbox.outbox_id
    AND e.destination = 'tombstone_publish'
    AND e.evidence_kind = 'aws_tombstone_published_verified';
  IF NOT FOUND
    OR v_evidence.evidence_body->>'provider' IS DISTINCT FROM 'aws-s3-object-lock'
    OR v_evidence.evidence_body->>'scope' IS DISTINCT FROM 'synthetic-staging-only'
    OR v_evidence.evidence_body->>'region' IS DISTINCT FROM 'us-west-2'
    OR v_evidence.evidence_body->>'bucketName' IS DISTINCT FROM p_external_account_ref
    OR v_evidence.evidence_body->>'encryptionAlgorithm' IS DISTINCT FROM 'AES-256-GCM'
    OR v_evidence.evidence_body->>'encryptionKeyRef' IS DISTINCT FROM p_encryption_key_ref
    OR v_evidence.evidence_body->>'ciphertextSha256' IS DISTINCT FROM p_ciphertext_sha256
    OR v_evidence.evidence_body->>'envelopeSha256' IS DISTINCT FROM p_envelope_sha256
    OR v_evidence.evidence_body->>'immutableStorageVerified' IS DISTINCT FROM 'true'
    OR v_evidence.evidence_body->>'readbackVerified' IS DISTINCT FROM 'true'
    OR nullif(v_evidence.evidence_body->>'objectKey','') IS NULL
    OR nullif(v_evidence.evidence_body->>'objectVersionId','') IS NULL
    OR nullif(v_evidence.evidence_body->>'retentionUntil','')::timestamptz IS DISTINCT FROM p_retention_until THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_aws_tombstone_evidence_required';
  END IF;

  v_object_key := v_evidence.evidence_body->>'objectKey';
  v_object_version_id := v_evidence.evidence_body->>'objectVersionId';
  IF v_object_key NOT LIKE 'staging/tombstones/%'
    OR p_external_object_ref IS DISTINCT FROM (v_object_key || ':' || v_object_version_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'tombstone_object_reference_mismatch';
  END IF;

  SELECT * INTO v_existing
  FROM private.account_closure_tombstone_sidecars s
  WHERE s.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.closure_id <> p_closure_id
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.external_store_code <> 'aws_s3_object_lock'
      OR v_existing.external_account_ref <> p_external_account_ref
      OR v_existing.external_object_ref <> p_external_object_ref
      OR v_existing.encryption_algorithm <> 'AES-256-GCM'
      OR v_existing.encryption_key_ref <> p_encryption_key_ref
      OR v_existing.ciphertext_sha256 <> p_ciphertext_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256
      OR v_existing.retention_until <> p_retention_until THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'tombstone_sidecar_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.tombstone_ref,
      (v_existing.immutable_storage_verified AND v_existing.readback_verified
        AND v_existing.verified_at IS NOT NULL);
    RETURN;
  END IF;

  INSERT INTO private.account_closure_tombstone_sidecars(
    tombstone_ref, closure_id, subject_ref, external_store_code,
    external_account_ref, external_object_ref, encryption_algorithm,
    encryption_key_ref, ciphertext_sha256, envelope_sha256,
    immutable_storage_verified, readback_verified, retention_until,
    evidence_ref, verified_at
  ) VALUES (
    p_tombstone_ref, p_closure_id, p_subject_ref, 'aws_s3_object_lock',
    p_external_account_ref, p_external_object_ref, 'AES-256-GCM',
    p_encryption_key_ref, p_ciphertext_sha256, p_envelope_sha256,
    true, true, p_retention_until, p_evidence_ref, clock_timestamp()
  );

  RETURN QUERY SELECT p_tombstone_ref, true;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_account_closure_tombstone_context_v1(text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_account_closure_tombstone_sidecar_v1(
  text,text,text,text,text,text,text,text,timestamptz,text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_account_closure_tombstone_context_v1(text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_closure_tombstone_sidecar_v1(
  text,text,text,text,text,text,text,text,timestamptz,text
) TO service_role;

COMMIT;
