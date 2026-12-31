-- R42 staging-only durable account-closure outbox executor.
-- Adds immutable work envelopes, execution evidence, and crash-safe Auth deletion targets.
-- It does not configure external providers or enable learner-account deletion.
BEGIN;

CREATE TABLE IF NOT EXISTS private.account_closure_work_payloads (
  payload_ref text PRIMARY KEY CHECK (payload_ref ~ '^wrk_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  destination text NOT NULL CHECK (destination IN (
    'paypal_subscription_cancel','processor_disposition','log_disposition',
    'backup_inventory','tombstone_publish','auth_identity_delete'
  )),
  payload_body jsonb NOT NULL CHECK (jsonb_typeof(payload_body) = 'object'),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (closure_id, destination)
);

ALTER TABLE private.account_closure_outbox
  DROP CONSTRAINT IF EXISTS account_closure_outbox_payload_ref_check;
ALTER TABLE private.account_closure_outbox
  ADD CONSTRAINT account_closure_outbox_payload_ref_check
  CHECK (payload_ref ~ '^wrk_[A-Za-z0-9_-]{12,96}$');
ALTER TABLE private.account_closure_outbox
  ADD CONSTRAINT account_closure_outbox_payload_ref_fkey
  FOREIGN KEY (payload_ref)
  REFERENCES private.account_closure_work_payloads(payload_ref)
  ON DELETE RESTRICT;

ALTER TABLE private.account_closure_outbox
  DROP CONSTRAINT IF EXISTS account_closure_outbox_destination_check;
ALTER TABLE private.account_closure_outbox
  ADD CONSTRAINT account_closure_outbox_destination_check
  CHECK (destination IN (
    'paypal_subscription_cancel','processor_disposition','log_disposition',
    'backup_inventory','tombstone_publish','auth_identity_delete'
  ));

CREATE TABLE IF NOT EXISTS private.account_closure_execution_evidence (
  evidence_ref text PRIMARY KEY CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  outbox_id text NOT NULL REFERENCES private.account_closure_outbox(outbox_id) ON DELETE RESTRICT,
  destination text NOT NULL CHECK (destination IN (
    'paypal_subscription_cancel','processor_disposition','log_disposition',
    'backup_inventory','tombstone_publish','auth_identity_delete'
  )),
  evidence_kind text NOT NULL CHECK (evidence_kind ~ '^[a-z][a-z0-9_]{0,63}$'),
  evidence_body jsonb NOT NULL CHECK (jsonb_typeof(evidence_body) = 'object'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS account_closure_execution_evidence_closure_idx
  ON private.account_closure_execution_evidence(closure_id, created_at);

CREATE TABLE IF NOT EXISTS private.account_closure_auth_deletion_targets (
  closure_id text PRIMARY KEY REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  auth_user_id uuid,
  auth_user_sha256 text NOT NULL CHECK (auth_user_sha256 ~ '^[a-f0-9]{64}$'),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','deleted')),
  deletion_evidence_ref text CHECK (
    deletion_evidence_ref IS NULL OR deletion_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'
  ),
  actor_ref text CHECK (actor_ref IS NULL OR actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  CHECK (
    (state = 'pending' AND auth_user_id IS NOT NULL AND deletion_evidence_ref IS NULL AND deleted_at IS NULL)
    OR (state = 'deleted' AND auth_user_id IS NULL AND deletion_evidence_ref IS NOT NULL
      AND actor_ref IS NOT NULL AND deleted_at IS NOT NULL)
  )
);

ALTER TABLE private.account_closure_work_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_execution_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_auth_deletion_targets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_closure_work_payloads,
  private.account_closure_execution_evidence,
  private.account_closure_auth_deletion_targets
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT ON private.account_closure_work_payloads TO service_role;
GRANT SELECT, INSERT ON private.account_closure_execution_evidence TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_auth_deletion_targets TO service_role;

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

  FOR v_destination, v_category IN
    SELECT x.destination, x.category_key
    FROM (VALUES
      ('paypal_subscription_cancel','paypal_subscription_metadata'),
      ('processor_disposition','external_ai_processors'),
      ('log_disposition','runtime_logs'),
      ('backup_inventory','storage_and_backups'),
      ('tombstone_publish','auth_identity')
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

CREATE OR REPLACE FUNCTION public.get_account_closure_worker_context_v1(p_closure_id text)
RETURNS TABLE(
  subject_ref text,
  closure_state text,
  closure_version bigint,
  auth_user_id uuid,
  auth_deletion_state text
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT o.subject_ref, o.state, o.version,
         coalesce(t.auth_user_id, s.auth_user_id),
         t.state
  FROM private.account_closure_operations o
  JOIN private.account_subject_refs s ON s.subject_ref = o.subject_ref
  LEFT JOIN private.account_closure_auth_deletion_targets t ON t.closure_id = o.closure_id
  WHERE o.closure_id = p_closure_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_account_closure_subject_binding_v1(p_closure_id text)
RETURNS TABLE(subject_ref text,binding_state text,auth_user_id uuid,closure_version bigint)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT s.subject_ref,s.binding_state,s.auth_user_id,o.version
  FROM private.account_closure_operations o
  JOIN private.account_subject_refs s ON s.subject_ref=o.subject_ref
  WHERE o.closure_id=p_closure_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_account_closure_disposition_v1(
  p_closure_id text,
  p_category_key text
)
RETURNS TABLE(status text,revision bigint,evidence_ref text)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT d.status,d.revision,d.evidence_ref
  FROM private.account_closure_dispositions d
  WHERE d.closure_id=p_closure_id AND d.category_key=p_category_key;
$function$;

CREATE OR REPLACE FUNCTION public.get_account_closure_outbox_dependencies_v1(
  p_closure_id text,
  p_current_outbox_id text
)
RETURNS TABLE(unresolved_count integer,failed_count integer)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    count(*) FILTER (WHERE o.state NOT IN ('processed','cancelled'))::integer,
    count(*) FILTER (WHERE o.state='failed')::integer
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id
    AND o.outbox_id<>p_current_outbox_id;
$function$;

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
  v_hash text;
  v_ref text;
BEGIN
  IF p_evidence_kind IS NULL OR p_evidence_kind !~ '^[a-z][a-z0-9_]{0,63}$'
    OR p_evidence_body IS NULL OR jsonb_typeof(p_evidence_body)<>'object'
    OR octet_length(p_evidence_body::text)>8192 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_execution_evidence';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_closure_outbox o
    WHERE o.outbox_id=p_outbox_id AND o.closure_id=p_closure_id
      AND o.destination=p_destination
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'outbox_evidence_target_mismatch';
  END IF;
  v_hash := encode(extensions.digest(convert_to(p_evidence_body::text,'UTF8'),'sha256'),'hex');
  v_ref := 'evd_' || replace(gen_random_uuid()::text,'-','');
  INSERT INTO private.account_closure_execution_evidence(
    evidence_ref,closure_id,outbox_id,destination,evidence_kind,evidence_body,evidence_sha256
  ) VALUES (
    v_ref,p_closure_id,p_outbox_id,p_destination,p_evidence_kind,p_evidence_body,v_hash
  );
  evidence_ref := v_ref;
  evidence_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_account_auth_deletion_v1(p_closure_id text)
RETURNS TABLE(auth_user_id uuid,auth_user_sha256 text,already_deleted boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_subject private.account_subject_refs%rowtype;
  v_user_id uuid;
  v_hash text;
  v_email text;
  v_state text;
BEGIN
  SELECT * INTO v_closure
  FROM private.account_closure_operations
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND OR v_closure.state<>'closed_with_receipt'
    OR NOT EXISTS (
      SELECT 1 FROM private.account_closure_completion_receipts r
      WHERE r.closure_id=p_closure_id
    ) THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_closure_receipt_required_before_auth_deletion';
  END IF;

  SELECT * INTO v_subject
  FROM private.account_subject_refs
  WHERE subject_ref=v_closure.subject_ref
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='account_subject_reference_missing';
  END IF;

  SELECT t.auth_user_id,t.auth_user_sha256,t.state
  INTO v_user_id,v_hash,v_state
  FROM private.account_closure_auth_deletion_targets t
  WHERE t.closure_id=p_closure_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_state='deleted' THEN
      auth_user_id := NULL;
      auth_user_sha256 := v_hash;
      already_deleted := true;
      RETURN NEXT;
      RETURN;
    END IF;
    IF v_user_id IS NULL OR v_subject.binding_state<>'detached' THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='auth_deletion_target_or_subject_detachment_invalid';
    END IF;
    auth_user_id := v_user_id;
    auth_user_sha256 := v_hash;
    already_deleted := false;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_subject.binding_state<>'active' OR v_subject.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='active_synthetic_subject_binding_required';
  END IF;
  v_user_id := v_subject.auth_user_id;
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id=v_user_id;
  IF NOT FOUND OR lower(coalesce(v_email,'')) NOT LIKE '%@example.invalid' THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='synthetic_staging_identity_required';
  END IF;
  v_hash := encode(extensions.digest(convert_to(v_user_id::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_auth_deletion_targets(
    closure_id,auth_user_id,auth_user_sha256,state
  ) VALUES (p_closure_id,v_user_id,v_hash,'pending');

  auth_user_id := v_user_id;
  auth_user_sha256 := v_hash;
  already_deleted := false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_auth_deletion_task_v1(p_closure_id text)
RETURNS TABLE(outbox_id text,duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_subject private.account_subject_refs%rowtype;
  v_target private.account_closure_auth_deletion_targets%rowtype;
  v_payload_ref text;
  v_body jsonb;
  v_hash text;
  v_outbox_id text;
BEGIN
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state<>'closed_with_receipt'
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_closure_receipt_required_before_auth_delete_task';
  END IF;
  SELECT * INTO v_subject FROM private.account_subject_refs
  WHERE subject_ref=v_closure.subject_ref FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='account_subject_reference_missing';
  END IF;
  SELECT * INTO v_target FROM private.account_closure_auth_deletion_targets
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_target.state<>'pending' OR v_target.auth_user_id IS NULL
    OR v_subject.binding_state<>'detached' OR v_subject.auth_user_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='prepared_detached_auth_deletion_target_required';
  END IF;

  SELECT o.outbox_id INTO v_outbox_id
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id AND o.destination='auth_identity_delete';
  IF FOUND THEN
    outbox_id:=v_outbox_id; duplicate:=true; RETURN NEXT; RETURN;
  END IF;

  v_payload_ref := 'wrk_' || replace(gen_random_uuid()::text,'-','');
  v_body := jsonb_build_object(
    'schemaVersion','1.0.0',
    'closureId',p_closure_id,
    'destination','auth_identity_delete',
    'categoryKey','auth_identity',
    'authUserSha256',v_target.auth_user_sha256,
    'scope','synthetic-staging-only'
  );
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_work_payloads(
    payload_ref,closure_id,category_key,destination,payload_body,payload_sha256
  ) VALUES (v_payload_ref,p_closure_id,'auth_identity','auth_identity_delete',v_body,v_hash);

  INSERT INTO private.account_closure_outbox(
    closure_id,subject_ref,category_key,destination,idempotency_key_hash,payload_ref,max_attempts
  ) VALUES (
    p_closure_id,v_closure.subject_ref,'auth_identity','auth_identity_delete',
    encode(extensions.digest(convert_to(p_closure_id || ':auth_identity_delete:r42-v1','UTF8'),'sha256'),'hex'),
    v_payload_ref,5
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;
  duplicate:=false;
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
BEGIN
  IF p_auth_user_sha256 IS NULL OR p_auth_user_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_auth_deletion_attestation';
  END IF;
  UPDATE private.account_closure_auth_deletion_targets
  SET auth_user_id=NULL,state='deleted',deletion_evidence_ref=p_evidence_ref,
      actor_ref=p_actor_ref,deleted_at=clock_timestamp(),updated_at=clock_timestamp()
  WHERE closure_id=p_closure_id AND state='pending'
    AND auth_user_sha256=p_auth_user_sha256 AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    IF EXISTS (
      SELECT 1 FROM private.account_closure_auth_deletion_targets t
      WHERE t.closure_id=p_closure_id AND t.state='deleted'
        AND t.auth_user_sha256=p_auth_user_sha256
    ) THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='auth_deletion_target_not_prepared';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_account_closure_workflow_v1(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_account_closure_worker_context_v1(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_account_closure_subject_binding_v1(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_account_closure_disposition_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_account_closure_outbox_dependencies_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_closure_execution_evidence_v1(text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.prepare_account_auth_deletion_v1(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.mark_account_auth_deleted_v1(text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_auth_deletion_task_v1(text) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_workflow_v1(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_account_closure_worker_context_v1(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_account_closure_subject_binding_v1(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_account_closure_disposition_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_account_closure_outbox_dependencies_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_closure_execution_evidence_v1(text,text,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_auth_deletion_v1(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_auth_deleted_v1(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_auth_deletion_task_v1(text) TO service_role;

COMMIT;
