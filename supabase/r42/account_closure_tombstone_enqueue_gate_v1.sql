-- Keep tombstone publication out of initial request intake.
-- A tombstone task may be queued only after all 22 dispositions, backup inventory,
-- every backup expiry and the four pre-tombstone assurance records are independently present.
BEGIN;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_workflow_v1(p_closure_id text)
RETURNS TABLE(enqueued integer, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_auth_user_id uuid;
  v_email text;
  v_confirmed_at timestamptz;
  v_destination text;
  v_category text;
  v_body jsonb;
  v_payload_ref text;
  v_hash text;
  v_inserted integer := 0;
BEGIN
  SELECT * INTO v_closure
  FROM private.account_closure_operations
  WHERE closure_id = p_closure_id
  FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'requested' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_not_in_request_intake_state';
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = v_closure.subject_ref
    AND s.binding_state = 'active';
  IF v_auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'synthetic_auth_subject_binding_missing';
  END IF;

  SELECT u.email, u.email_confirmed_at
  INTO v_email, v_confirmed_at
  FROM auth.users u
  WHERE u.id = v_auth_user_id;
  IF NOT FOUND OR lower(coalesce(v_email, '')) NOT LIKE '%@example.invalid'
    OR v_confirmed_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'synthetic_staging_identity_required';
  END IF;

  -- These four work items gather evidence. Tombstone publication is deliberately
  -- excluded and has its own evidence-gated enqueue RPC below.
  FOR v_destination, v_category IN
    SELECT x.destination, x.category_key
    FROM (VALUES
      ('paypal_subscription_cancel','paypal_subscription_metadata'),
      ('processor_disposition','external_ai_processors'),
      ('log_disposition','runtime_logs'),
      ('backup_inventory','storage_and_backups')
    ) AS x(destination, category_key)
    ORDER BY x.destination
  LOOP
    v_body := jsonb_build_object(
      'schemaVersion','1.0.0',
      'closureId',p_closure_id,
      'destination',v_destination,
      'categoryKey',v_category,
      'scope','synthetic-staging-only'
    );
    v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');

    SELECT p.payload_ref INTO v_payload_ref
    FROM private.account_closure_work_payloads p
    WHERE p.closure_id = p_closure_id AND p.destination = v_destination;

    IF v_payload_ref IS NULL THEN
      v_payload_ref := 'wrk_' || replace(gen_random_uuid()::text,'-','');
      INSERT INTO private.account_closure_work_payloads(
        payload_ref,closure_id,category_key,destination,payload_body,payload_sha256
      ) VALUES (
        v_payload_ref,p_closure_id,v_category,v_destination,v_body,v_hash
      )
      ON CONFLICT (closure_id,destination) DO NOTHING;

      SELECT p.payload_ref INTO v_payload_ref
      FROM private.account_closure_work_payloads p
      WHERE p.closure_id = p_closure_id AND p.destination = v_destination;
    END IF;

    INSERT INTO private.account_closure_outbox(
      closure_id,subject_ref,category_key,destination,
      idempotency_key_hash,payload_ref,max_attempts
    ) VALUES (
      p_closure_id,v_closure.subject_ref,v_category,v_destination,
      encode(extensions.digest(convert_to(p_closure_id || ':' || v_destination || ':r42-v1','UTF8'),'sha256'),'hex'),
      v_payload_ref,20
    )
    ON CONFLICT (closure_id,destination,idempotency_key_hash) DO NOTHING;

    IF FOUND THEN v_inserted := v_inserted + 1; END IF;
  END LOOP;

  enqueued := v_inserted;
  duplicate := (v_inserted = 0);
  RETURN NEXT;
END;
$function$;

-- The generic task helper may queue the four ordinary evidence-gathering tasks,
-- but can never create tombstone_publish. Only the gated RPC below can do that.
CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text,duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_payload private.account_closure_work_payloads%rowtype;
  v_id text;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL OR p_category_key !~ '^[a-z][a-z0-9_]{0,63}$'
    OR p_idempotency_key_hash IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref IS NULL OR p_payload_ref !~ '^wrk_[A-Za-z0-9_-]{12,96}$'
    OR p_destination IS NULL OR p_destination NOT IN (
      'paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory'
    )
    OR p_max_attempts IS NULL OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_closure_outbox_task';
  END IF;

  SELECT * INTO v_row
  FROM private.account_closure_operations
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='closure_not_found';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='closure_outbox_is_terminal';
  END IF;

  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads
  WHERE payload_ref=p_payload_ref
    AND closure_id=p_closure_id
    AND category_key=p_category_key
    AND destination=p_destination;
  IF NOT FOUND
    OR v_payload.payload_sha256 <>
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex') THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='immutable_closure_work_payload_required';
  END IF;

  SELECT o.outbox_id INTO v_id
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id
    AND o.destination=p_destination
    AND o.idempotency_key_hash=p_idempotency_key_hash;
  IF FOUND THEN
    outbox_id:=v_id;
    duplicate:=true;
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO private.account_closure_outbox(
    closure_id,subject_ref,category_key,destination,
    idempotency_key_hash,payload_ref,max_attempts
  ) VALUES (
    p_closure_id,v_row.subject_ref,p_category_key,p_destination,
    p_idempotency_key_hash,p_payload_ref,p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;

  duplicate:=false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_tombstone_task_v1(
  p_closure_id text
)
RETURNS TABLE(outbox_id text,duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_subject private.account_subject_refs%rowtype;
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_category_count integer;
  v_category_unresolved integer;
  v_category_without_evidence integer;
  v_snapshot_count integer;
  v_snapshot_unverified integer;
  v_latest_snapshot_expiry timestamptz;
  v_required_retention timestamptz;
  v_assurance_count integer;
  v_category_json jsonb;
  v_snapshot_json jsonb;
  v_body jsonb;
  v_payload_ref text;
  v_hash text;
  v_existing_outbox_id text;
  v_existing_payload_sha256 text;
BEGIN
  SELECT * INTO v_closure
  FROM private.account_closure_operations
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND OR v_closure.state<>'backup_expiry_pending' THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_enqueue_requires_backup_expiry_pending';
  END IF;

  SELECT * INTO v_subject
  FROM private.account_subject_refs s
  WHERE s.subject_ref=v_closure.subject_ref
    AND s.binding_state='active'
    AND s.auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='active_synthetic_subject_binding_required';
  END IF;

  SELECT u.email,u.email_confirmed_at
  INTO v_user_email,v_email_confirmed_at
  FROM auth.users u
  WHERE u.id=v_subject.auth_user_id;
  IF NOT FOUND OR lower(coalesce(v_user_email,'')) NOT LIKE '%@example.invalid'
    OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='synthetic_staging_identity_required';
  END IF;

  SELECT count(*)::integer,
         count(*) FILTER (WHERE d.status NOT IN ('completed','retained','not_applicable'))::integer,
         count(*) FILTER (WHERE d.evidence_ref IS NULL)::integer
  INTO v_category_count,v_category_unresolved,v_category_without_evidence
  FROM private.account_closure_dispositions d
  WHERE d.closure_id=p_closure_id;
  IF v_category_count<>22 OR v_category_unresolved<>0 OR v_category_without_evidence<>0 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_category_dispositions_incomplete';
  END IF;

  SELECT * INTO v_inventory
  FROM private.account_closure_backup_inventories i
  WHERE i.closure_id=p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_backup_inventory_incomplete';
  END IF;

  SELECT count(*)::integer,
         count(*) FILTER (
           WHERE s.expiry_verified IS DISTINCT FROM true
             OR s.expires_at IS NULL
             OR s.evidence_ref IS NULL
         )::integer,
         max(s.expires_at)
  INTO v_snapshot_count,v_snapshot_unverified,v_latest_snapshot_expiry
  FROM private.account_closure_backup_snapshots s
  WHERE s.closure_id=p_closure_id;

  IF v_snapshot_count=0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_empty_backup_inventory_not_attested';
  END IF;
  IF v_snapshot_count>0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM false THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_backup_inventory_attestation_conflict';
  END IF;
  IF v_snapshot_unverified<>0 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_backup_expiry_unverified';
  END IF;

  SELECT count(*)::integer
  INTO v_assurance_count
  FROM private.account_closure_assurance_evidence a
  WHERE a.closure_id=p_closure_id
    AND a.assurance_key IN (
      'primary_data_disposition','provider_disposition','log_disposition','backup_expiry'
    )
    AND a.verified=true
    AND a.evidence_ref IS NOT NULL;
  IF v_assurance_count<>4 THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_prepublication_assurance_incomplete';
  END IF;

  v_required_retention :=
    greatest(coalesce(v_latest_snapshot_expiry,v_closure.requested_at),v_closure.requested_at)
    + interval '30 days';

  SELECT jsonb_agg(jsonb_build_object(
    'category',d.category_key,
    'status',d.status,
    'evidenceRef',d.evidence_ref,
    'retentionBasisCode',d.retention_basis_code,
    'retentionUntil',CASE WHEN d.retention_until IS NULL THEN NULL
      ELSE to_char(d.retention_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
  ) ORDER BY d.category_key)
  INTO v_category_json
  FROM private.account_closure_dispositions d
  WHERE d.closure_id=p_closure_id;

  SELECT coalesce(jsonb_agg(s.snapshot_ref ORDER BY s.snapshot_ref),'[]'::jsonb)
  INTO v_snapshot_json
  FROM private.account_closure_backup_snapshots s
  WHERE s.closure_id=p_closure_id;

  v_body := jsonb_build_object(
    'schemaVersion','1.0.0',
    'closureId',p_closure_id,
    'destination','tombstone_publish',
    'categoryKey','auth_identity',
    'scope','synthetic-staging-only',
    'categoryDispositions',v_category_json,
    'backupInventoryEvidenceRef',v_inventory.inventory_evidence_ref,
    'backupSnapshotRefs',v_snapshot_json,
    'requiredRetentionUntil',to_char(v_required_retention AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');

  SELECT o.outbox_id,p.payload_sha256
  INTO v_existing_outbox_id,v_existing_payload_sha256
  FROM private.account_closure_outbox o
  JOIN private.account_closure_work_payloads p
    ON p.payload_ref=o.payload_ref
   AND p.closure_id=o.closure_id
   AND p.destination=o.destination
  WHERE o.closure_id=p_closure_id
    AND o.destination='tombstone_publish'
    AND o.idempotency_key_hash=encode(
      extensions.digest(convert_to(p_closure_id || ':tombstone_publish:r42-v1','UTF8'),'sha256'),'hex'
    );
  IF FOUND THEN
    IF v_existing_payload_sha256 <>
      encode(extensions.digest(convert_to((
        SELECT p.payload_body::text
        FROM private.account_closure_work_payloads p
        WHERE p.payload_ref=(
          SELECT o.payload_ref FROM private.account_closure_outbox o
          WHERE o.outbox_id=v_existing_outbox_id
        )
      ),'UTF8'),'sha256'),'hex') THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='tombstone_existing_payload_integrity_failed';
    END IF;
    outbox_id:=v_existing_outbox_id;
    duplicate:=true;
    RETURN NEXT;
    RETURN;
  END IF;

  v_payload_ref := 'wrk_' || replace(gen_random_uuid()::text,'-','');
  INSERT INTO private.account_closure_work_payloads(
    payload_ref,closure_id,category_key,destination,payload_body,payload_sha256
  ) VALUES (
    v_payload_ref,p_closure_id,'auth_identity','tombstone_publish',v_body,v_hash
  );

  INSERT INTO private.account_closure_outbox(
    closure_id,subject_ref,category_key,destination,
    idempotency_key_hash,payload_ref,max_attempts
  ) VALUES (
    p_closure_id,v_closure.subject_ref,'auth_identity','tombstone_publish',
    encode(extensions.digest(convert_to(p_closure_id || ':tombstone_publish:r42-v1','UTF8'),'sha256'),'hex'),
    v_payload_ref,20
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;

  duplicate:=false;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_account_closure_workflow_v1(text)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_workflow_v1(text)
TO service_role;

REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer)
TO service_role;

REVOKE ALL ON FUNCTION public.enqueue_account_closure_tombstone_task_v1(text)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_tombstone_task_v1(text)
TO service_role;

COMMIT;
