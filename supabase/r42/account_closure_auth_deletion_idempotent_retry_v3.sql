-- Require a live closure-scoped worker lease before recording execution evidence.
BEGIN;

CREATE OR REPLACE FUNCTION public.record_account_closure_execution_evidence_v1(
  p_closure_id text,
  p_outbox_id text,
  p_destination text,
  p_evidence_kind text,
  p_evidence_body jsonb
)
RETURNS TABLE(evidence_ref text,evidence_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_outbox private.account_closure_outbox%rowtype;
  v_hash text;
  v_ref text;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_outbox_id IS NULL OR p_outbox_id !~ '^out_[A-Za-z0-9_-]{12,96}$'
    OR p_destination IS NULL
    OR p_evidence_kind IS NULL OR p_evidence_kind !~ '^[a-z][a-z0-9_]{0,63}$'
    OR p_evidence_body IS NULL OR jsonb_typeof(p_evidence_body)<>'object'
    OR octet_length(p_evidence_body::text)>8192 THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_closure_execution_evidence';
  END IF;

  SELECT * INTO v_outbox
  FROM private.account_closure_outbox o
  WHERE o.outbox_id=p_outbox_id
    AND o.closure_id=p_closure_id
    AND o.destination=p_destination
  FOR UPDATE;
  IF NOT FOUND OR v_outbox.state<>'leased'
    OR v_outbox.lease_owner IS NULL
    OR v_outbox.lease_expires_at IS NULL
    OR v_outbox.lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='active_outbox_lease_required_for_execution_evidence';
  END IF;

  v_hash := encode(extensions.digest(convert_to(p_evidence_body::text,'UTF8'),'sha256'),'hex');
  v_ref := 'evd_' || replace(gen_random_uuid()::text,'-','');
  INSERT INTO private.account_closure_execution_evidence(
    evidence_ref,closure_id,outbox_id,destination,evidence_kind,evidence_body,evidence_sha256
  ) VALUES (
    v_ref,p_closure_id,p_outbox_id,p_destination,p_evidence_kind,p_evidence_body,v_hash
  );
  evidence_ref:=v_ref;
  evidence_sha256:=v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_auth_deleted_v1(
  p_closure_id text,
  p_auth_user_sha256 text,
  p_evidence_ref text,
  p_actor_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_subject private.account_subject_refs%rowtype;
  v_target private.account_closure_auth_deletion_targets%rowtype;
  v_evidence private.account_closure_execution_evidence%rowtype;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_user_sha256 IS NULL OR p_auth_user_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_auth_deletion_attestation';
  END IF;

  SELECT * INTO v_closure
  FROM private.account_closure_operations
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND OR v_closure.state<>'closed_with_receipt'
    OR NOT EXISTS (
      SELECT 1 FROM private.account_closure_completion_receipts r
      WHERE r.closure_id=p_closure_id
    ) THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_closure_receipt_required_before_auth_delete_attestation';
  END IF;

  SELECT * INTO v_subject
  FROM private.account_subject_refs
  WHERE subject_ref=v_closure.subject_ref
  FOR UPDATE;
  IF NOT FOUND OR v_subject.binding_state<>'detached' OR v_subject.auth_user_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='detached_account_subject_reference_required';
  END IF;

  SELECT e.* INTO v_evidence
  FROM private.account_closure_execution_evidence e
  JOIN private.account_closure_outbox o
    ON o.outbox_id=e.outbox_id
   AND o.closure_id=e.closure_id
   AND o.destination=e.destination
  WHERE e.evidence_ref=p_evidence_ref
    AND e.closure_id=p_closure_id
    AND e.destination='auth_identity_delete'
    AND o.destination='auth_identity_delete'
    AND o.state='leased'
    AND o.lease_owner IS NOT NULL
    AND o.lease_expires_at>clock_timestamp();
  IF NOT FOUND
    OR v_evidence.evidence_kind<>'auth_user_deleted_verified'
    OR v_evidence.evidence_body->>'scope'<>'synthetic-staging-only'
    OR v_evidence.evidence_body->>'authUserSha256'<>p_auth_user_sha256
    OR v_evidence.evidence_body->>'verifiedAbsent'<>'true'
    OR NOT (
      v_evidence.evidence_body->>'deleteApiInvoked'='true'
      OR v_evidence.evidence_body->>'alreadyMarkedDeleted'='true'
    )
    OR v_evidence.evidence_sha256 <>
      encode(extensions.digest(convert_to(v_evidence.evidence_body::text,'UTF8'),'sha256'),'hex') THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_auth_deletion_execution_evidence_required';
  END IF;

  SELECT * INTO v_target
  FROM private.account_closure_auth_deletion_targets
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND OR v_target.auth_user_sha256<>p_auth_user_sha256 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='auth_deletion_target_not_prepared';
  END IF;

  IF v_target.state='deleted' THEN
    -- The original immutable evidence reference is retained on the target.
    -- A later worker retry may have a new lease, actor, and evidence reference;
    -- accept it only after the new evidence above independently passes all
    -- closure, task, lease, subject-hash, synthetic-scope and hash checks.
    IF v_target.auth_user_id IS NULL
      AND v_target.deletion_evidence_ref IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM private.account_closure_execution_evidence original
        WHERE original.evidence_ref=v_target.deletion_evidence_ref
          AND original.closure_id=p_closure_id
          AND original.destination='auth_identity_delete'
          AND original.evidence_kind='auth_user_deleted_verified'
          AND original.evidence_body->>'scope'='synthetic-staging-only'
          AND original.evidence_body->>'authUserSha256'=p_auth_user_sha256
          AND original.evidence_body->>'verifiedAbsent'='true'
          AND original.evidence_sha256=
            encode(extensions.digest(convert_to(original.evidence_body::text,'UTF8'),'sha256'),'hex')
      ) THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='auth_deletion_attestation_conflict';
  END IF;

  IF v_target.state<>'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='auth_deletion_target_not_pending';
  END IF;

  UPDATE private.account_closure_auth_deletion_targets
  SET auth_user_id=NULL,state='deleted',deletion_evidence_ref=p_evidence_ref,
      actor_ref=p_actor_ref,deleted_at=clock_timestamp(),updated_at=clock_timestamp()
  WHERE closure_id=p_closure_id
    AND state='pending'
    AND auth_user_sha256=p_auth_user_sha256
    AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='auth_deletion_target_compare_and_set_conflict';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_account_closure_execution_evidence_v1(text,text,text,text,jsonb)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_account_closure_execution_evidence_v1(text,text,text,text,jsonb)
TO service_role;
REVOKE ALL ON FUNCTION public.mark_account_auth_deleted_v1(text,text,text,text)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mark_account_auth_deleted_v1(text,text,text,text)
TO service_role;

COMMIT;
