-- Durable v2 restore replay target, per-category ledger, and verified receipt writer.
-- Apply after account_closure_persistence_v1.sql. No external network/provider calls occur here.
BEGIN;

ALTER TABLE private.account_restore_tombstone_replays
  ADD COLUMN IF NOT EXISTS replay_target_ref text,
  ADD COLUMN IF NOT EXISTS manifest_sha256 text,
  ADD COLUMN IF NOT EXISTS envelope_sha256 text;

-- Downgrade legacy caller-asserted receipts: the previous RPC did not execute or verify deletion.
UPDATE private.account_restore_tombstone_replays
SET disposition_applied = false,
    evidence_ref = NULL,
    replay_target_ref = NULL,
    manifest_sha256 = NULL,
    envelope_sha256 = NULL
WHERE disposition_applied = true;

ALTER TABLE private.account_restore_tombstone_replays
  DROP CONSTRAINT IF EXISTS account_restore_tombstone_replays_v2_applied_check;
ALTER TABLE private.account_restore_tombstone_replays
  ADD CONSTRAINT account_restore_tombstone_replays_v2_applied_check
  CHECK (
    disposition_applied = false
    OR (
      evidence_ref IS NOT NULL
      AND replay_target_ref IS NOT NULL
      AND replay_target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}
CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND manifest_sha256 IS NOT NULL
      AND manifest_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND envelope_sha256 IS NOT NULL
      AND envelope_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND manifest_sha256 IS NOT NULL
      AND manifest_sha256 ~ '^[a-f0-9]{64}
CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND manifest_sha256 IS NOT NULL
      AND manifest_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND envelope_sha256 IS NOT NULL
      AND envelope_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND envelope_sha256 IS NOT NULL
      AND envelope_sha256 ~ '^[a-f0-9]{64}
CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND manifest_sha256 IS NOT NULL
      AND manifest_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND envelope_sha256 IS NOT NULL
      AND envelope_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND manifest_sha256 IS NOT NULL
      AND manifest_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

      AND envelope_sha256 IS NOT NULL
      AND envelope_sha256 ~ '^[a-f0-9]{64}    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;

    )
  );

CREATE TABLE IF NOT EXISTS private.account_restore_replay_targets (
  target_ref text PRIMARY KEY DEFAULT ('rpl_' || replace(gen_random_uuid()::text, '-', ''))
    CHECK (target_ref ~ '^rpl_[A-Za-z0-9_-]{12,96}$'),
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid,
  auth_deleted_at timestamptz,
  auth_delete_evidence_ref text CHECK (auth_delete_evidence_ref IS NULL OR auth_delete_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  flow_state_purged_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed')),
  postconditions_evidence_ref text CHECK (postconditions_evidence_ref IS NULL OR postconditions_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (restore_ref,tombstone_ref),
  CHECK (
    state <> 'completed'
    OR (
      auth_user_id IS NULL
      AND auth_deleted_at IS NOT NULL
      AND flow_state_purged_at IS NOT NULL
      AND postconditions_evidence_ref IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_replay_dispositions (
  target_ref text NOT NULL REFERENCES private.account_restore_replay_targets(target_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  desired_status text NOT NULL CHECK (desired_status IN ('completed','retained','not_applicable')),
  source_evidence_ref text NOT NULL CHECK (source_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  application_state text NOT NULL DEFAULT 'pending' CHECK (application_state IN ('pending','verified','failed')),
  replay_evidence_ref text CHECK (replay_evidence_ref IS NULL OR replay_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  PRIMARY KEY(target_ref,category_key),
  CHECK (
    (desired_status = 'retained' AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (desired_status <> 'retained' AND retention_basis_code IS NULL AND retention_until IS NULL)
  ),
  CHECK (application_state <> 'verified' OR (replay_evidence_ref IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_release_checks (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  check_key text NOT NULL CHECK (check_key IN (
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  )),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref,check_key)
);

ALTER TABLE private.account_restore_replay_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_replay_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_release_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions, private.account_restore_release_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.account_restore_replay_targets,
  private.account_restore_replay_dispositions,
  private.account_restore_release_checks TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_account_restore_replay_target_v2(
  p_restore_ref text,
  p_snapshot_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_manifest_sha256 text,
  p_envelope_sha256 text,
  p_category_dispositions jsonb
)
RETURNS TABLE(target_ref text, auth_user_id uuid, auth_deletion_state text, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_replay_targets%rowtype;
  v_auth_user_id uuid;
  v_item jsonb;
  v_category text;
  v_status text;
  v_evidence_ref text;
  v_retention_basis text;
  v_retention_until timestamptz;
  v_count integer;
  v_distinct integer;
  v_malformed integer;
  v_target_ref text;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref IS NULL OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$'
    OR p_tombstone_ref IS NULL OR p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref IS NULL OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch IS NULL OR p_closure_epoch < 1
    OR p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_envelope_sha256 IS NULL OR p_envelope_sha256 !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_category_dispositions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_replay_target_input';
  END IF;
  IF jsonb_array_length(p_category_dispositions) <> 22 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_requires_22_categories';
  END IF;

  SELECT count(*),
         count(DISTINCT item->>'category'),
         count(*) FILTER (
           WHERE jsonb_typeof(item) <> 'object'
             OR CASE WHEN jsonb_typeof(item) = 'object' THEN (SELECT count(*) FROM jsonb_object_keys(item)) ELSE -1 END <> 5
             OR NOT (item ?& ARRAY['category','status','evidenceRef','retentionBasisCode','retentionUntil'])
         )
    INTO v_count, v_distinct, v_malformed
  FROM jsonb_array_elements(p_category_dispositions) AS x(item);
  IF v_count <> 22 OR v_distinct <> 22 OR v_malformed <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_manifest_shape_invalid';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_category_dispositions) AS x(item)
    LEFT JOIN private.account_closure_category_catalog c
      ON c.category_key = item->>'category'
    WHERE c.category_key IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_unknown';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> p_snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> p_manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_manifest_gate_failed';
  END IF;

  SELECT t.* INTO v_existing
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.tombstone_ref = p_tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.snapshot_ref <> p_snapshot_ref
      OR v_existing.subject_ref <> p_subject_ref
      OR v_existing.closure_epoch <> p_closure_epoch
      OR v_existing.manifest_sha256 <> p_manifest_sha256
      OR v_existing.envelope_sha256 <> p_envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_target_idempotency_conflict';
    END IF;
    RETURN QUERY SELECT v_existing.target_ref, v_existing.auth_user_id,
      CASE WHEN v_existing.auth_deleted_at IS NULL THEN 'pending' ELSE 'completed' END, true;
    RETURN;
  END IF;

  SELECT s.auth_user_id INTO v_auth_user_id
  FROM private.account_subject_refs s
  WHERE s.subject_ref = p_subject_ref
    AND s.binding_state = 'active'
    AND s.auth_user_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_auth_binding_not_found';
  END IF;

  INSERT INTO private.account_restore_replay_targets(
    restore_ref,snapshot_ref,tombstone_ref,subject_ref,closure_epoch,
    manifest_sha256,envelope_sha256,auth_user_id
  ) VALUES (
    p_restore_ref,p_snapshot_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,
    p_manifest_sha256,p_envelope_sha256,v_auth_user_id
  ) RETURNING private.account_restore_replay_targets.target_ref INTO v_target_ref;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_category_dispositions)
  LOOP
    v_category := v_item->>'category';
    v_status := v_item->>'status';
    v_evidence_ref := v_item->>'evidenceRef';
    v_retention_basis := v_item->>'retentionBasisCode';
    v_retention_until := NULLIF(v_item->>'retentionUntil','')::timestamptz;

    IF v_status IS NULL OR v_status NOT IN ('completed','retained','not_applicable')
      OR v_evidence_ref IS NULL OR v_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR (v_status = 'retained' AND (
        v_retention_basis IS NULL
        OR v_retention_basis NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
        OR v_retention_until IS NULL OR v_retention_until <= clock_timestamp()
      ))
      OR (v_status <> 'retained' AND (
        v_retention_basis IS NOT NULL OR v_retention_until IS NOT NULL
      )) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_disposition_invalid';
    END IF;

    INSERT INTO private.account_restore_replay_dispositions(
      target_ref,category_key,desired_status,source_evidence_ref,
      retention_basis_code,retention_until
    ) VALUES (
      v_target_ref,v_category,v_status,v_evidence_ref,
      v_retention_basis,v_retention_until
    );
  END LOOP;

  UPDATE private.account_subject_refs
  SET auth_user_id = NULL,
      binding_state = 'detached',
      closure_epoch = GREATEST(closure_epoch,p_closure_epoch),
      detached_at = clock_timestamp()
  WHERE subject_ref = p_subject_ref
    AND binding_state = 'active'
    AND auth_user_id = v_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restored_subject_binding_detachment_failed';
  END IF;

  RETURN QUERY SELECT v_target_ref, v_auth_user_id, 'pending'::text, false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_replay_disposition_v2(
  p_target_ref text,
  p_category_key text,
  p_replay_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL
    OR p_replay_evidence_ref IS NULL OR p_replay_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_disposition_receipt';
  END IF;

  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_pending';
  END IF;
  IF p_category_key = 'auth_identity' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'auth_identity_disposition_requires_verified_auth_deletion';
  END IF;

  SELECT d.* INTO v_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = p_category_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'restore_replay_category_not_found';
  END IF;
  IF v_item.application_state = 'verified' THEN
    IF v_item.replay_evidence_ref = p_replay_evidence_ref THEN RETURN true; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_replay_category_receipt_conflict';
  END IF;
  IF v_item.application_state = 'failed' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_category_failed';
  END IF;

  UPDATE private.account_restore_replay_dispositions
  SET application_state = 'verified',
      replay_evidence_ref = p_replay_evidence_ref,
      verified_at = clock_timestamp()
  WHERE target_ref = p_target_ref AND category_key = p_category_key;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_account_restore_replay_flow_state_v2(
  p_target_ref text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_deleted integer;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_target_ref';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending' OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_purgeable';
  END IF;

  -- Repeat the purge on retry because a row can arrive before Auth hard-delete.
  DELETE FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_flow_state_purge_incomplete';
  END IF;
  UPDATE private.account_restore_replay_targets
  SET flow_state_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN v_deleted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_account_restore_replay_auth_deleted_v2(
  p_target_ref text,
  p_auth_delete_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_auth_item private.account_restore_replay_dispositions%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_auth_delete_evidence_ref IS NULL OR p_auth_delete_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_auth_delete_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND OR v_target.state <> 'pending'
    OR v_target.auth_user_id IS NULL
    OR v_target.flow_state_purged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_preconditions_incomplete';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_delete_residual_records_found';
  END IF;

  SELECT d.* INTO v_auth_item
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref AND d.category_key = 'auth_identity'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_replay_disposition_missing';
  END IF;
  IF v_auth_item.desired_status NOT IN ('completed','not_applicable') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'auth_identity_disposition_not_deletable';
  END IF;
  IF v_auth_item.application_state = 'verified' THEN
    IF v_auth_item.replay_evidence_ref <> p_auth_delete_evidence_ref THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'auth_identity_disposition_receipt_conflict';
    END IF;
  ELSE
    UPDATE private.account_restore_replay_dispositions
    SET application_state = 'verified',
        replay_evidence_ref = p_auth_delete_evidence_ref,
        verified_at = clock_timestamp()
    WHERE target_ref = p_target_ref AND category_key = 'auth_identity';
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_deleted_at = COALESCE(auth_deleted_at,clock_timestamp()),
      auth_delete_evidence_ref = COALESCE(auth_delete_evidence_ref,p_auth_delete_evidence_ref),
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_restore_replay_v2(
  p_target_ref text,
  p_postconditions_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_target private.account_restore_replay_targets%rowtype;
  v_verified integer;
  v_total integer;
  v_existing private.account_restore_tombstone_replays%rowtype;
  v_quarantine private.account_restore_quarantines%rowtype;
BEGIN
  IF p_target_ref IS NULL OR p_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR p_postconditions_evidence_ref IS NULL OR p_postconditions_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_replay_finalization_receipt';
  END IF;
  SELECT t.* INTO v_target
  FROM private.account_restore_replay_targets t
  WHERE t.target_ref = p_target_ref
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_target_not_found'; END IF;

  IF v_target.state = 'completed' THEN
    SELECT r.* INTO v_existing
    FROM private.account_restore_tombstone_replays r
    WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref;
    IF FOUND AND v_existing.disposition_applied
      AND v_existing.replay_target_ref = v_target.target_ref
      AND v_existing.manifest_sha256 = v_target.manifest_sha256
      AND v_existing.envelope_sha256 = v_target.envelope_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'completed_replay_receipt_missing_or_mismatched';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = v_target.restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.snapshot_ref <> v_target.snapshot_ref
    OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_sha256 <> v_target.manifest_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_changed_before_receipt';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.application_state = 'verified')
    INTO v_total, v_verified
  FROM private.account_restore_replay_dispositions d
  WHERE d.target_ref = p_target_ref;
  IF v_total <> 22 OR v_verified <> 22
    OR v_target.auth_user_id IS NULL
    OR v_target.auth_deleted_at IS NULL
    OR v_target.flow_state_purged_at IS NULL
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.mfa_recovery_code_sets r WHERE r.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_authorizations o WHERE o.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.oauth_consents c WHERE c.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.one_time_tokens t WHERE t.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.scim_users s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_challenges w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.webauthn_credentials w WHERE w.user_id = v_target.auth_user_id)
    OR EXISTS (SELECT 1 FROM auth.refresh_tokens r WHERE r.user_id = v_target.auth_user_id::text)
    OR EXISTS (SELECT 1 FROM auth.flow_state f WHERE f.user_id = v_target.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_postconditions_incomplete';
  END IF;

  SELECT r.* INTO v_existing
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = v_target.restore_ref AND r.tombstone_ref = v_target.tombstone_ref
  FOR UPDATE;
  IF FOUND THEN
    IF NOT v_existing.disposition_applied
      OR v_existing.replay_target_ref <> v_target.target_ref
      OR v_existing.manifest_sha256 <> v_target.manifest_sha256
      OR v_existing.envelope_sha256 <> v_target.envelope_sha256 THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'untrusted_legacy_replay_receipt_conflict';
    END IF;
  ELSE
    INSERT INTO private.account_restore_tombstone_replays(
      restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,
      evidence_ref,replay_target_ref,manifest_sha256,envelope_sha256
    ) VALUES (
      v_target.restore_ref,v_target.tombstone_ref,v_target.subject_ref,v_target.closure_epoch,true,
      p_postconditions_evidence_ref,v_target.target_ref,v_target.manifest_sha256,v_target.envelope_sha256
    );
  END IF;

  UPDATE private.account_restore_replay_targets
  SET auth_user_id = NULL,
      state = 'completed',
      postconditions_evidence_ref = p_postconditions_evidence_ref,
      updated_at = clock_timestamp()
  WHERE target_ref = p_target_ref;
  RETURN true;
END;
$function$;

-- Restore release requires verified execution records bound to the signed sidecar and envelope.
-- Remove the v1 caller-asserted boolean release interface.
DROP FUNCTION IF EXISTS public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean);

CREATE OR REPLACE FUNCTION public.record_account_restore_release_check_v2(
  p_restore_ref text,
  p_check_key text,
  p_evidence_ref text,
  p_evidence_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_existing private.account_restore_release_checks%rowtype;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_check_key NOT IN ('auth','rls','foreign_keys','billing_links','export_disabled','provider_egress')
    OR p_evidence_ref IS NULL OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_check';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_eligible_for_release_evidence';
  END IF;

  SELECT c.* INTO v_existing
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref AND c.check_key = p_check_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.evidence_ref = p_evidence_ref
      AND v_existing.evidence_sha256 = p_evidence_sha256 THEN
      RETURN true;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'restore_release_check_evidence_conflict';
  END IF;

  INSERT INTO private.account_restore_release_checks(
    restore_ref,check_key,evidence_ref,evidence_sha256
  ) VALUES (
    p_restore_ref,p_check_key,p_evidence_ref,p_evidence_sha256
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v2(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_quarantine private.account_restore_quarantines%rowtype;
  v_expected integer;
  v_actual integer;
  v_unapplied integer;
  v_unbound integer;
  v_release_checks integer;
  v_pending_targets integer;
BEGIN
  IF p_restore_ref IS NULL OR p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref IS NULL OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref IS NULL OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;

  SELECT q.* INTO v_quarantine
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref
  FOR UPDATE;
  IF NOT FOUND OR v_quarantine.state <> 'quarantined'
    OR v_quarantine.traffic_enabled IS DISTINCT FROM false
    OR v_quarantine.provider_egress_blocked IS DISTINCT FROM true
    OR v_quarantine.sidecar_manifest_verified IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing';
  END IF;

  SELECT count(*) INTO v_release_checks
  FROM private.account_restore_release_checks c
  WHERE c.restore_ref = p_restore_ref
    AND c.evidence_ref IS NOT NULL AND c.evidence_sha256 IS NOT NULL;
  IF v_release_checks <> 6 OR EXISTS (
    SELECT 1
    FROM unnest(ARRAY['auth','rls','foreign_keys','billing_links','export_disabled','provider_egress']) required(check_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM private.account_restore_release_checks c
      WHERE c.restore_ref = p_restore_ref AND c.check_key = required.check_key
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_evidence_checks_incomplete';
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE r.disposition_applied = false),
         count(*) FILTER (
           WHERE r.replay_target_ref IS NULL OR r.manifest_sha256 IS NULL OR r.envelope_sha256 IS NULL
         )
    INTO v_actual, v_unapplied, v_unbound
  FROM private.account_restore_tombstone_replays r
  WHERE r.restore_ref = p_restore_ref;

  SELECT count(*) INTO v_pending_targets
  FROM private.account_restore_replay_targets t
  WHERE t.restore_ref = p_restore_ref AND t.state <> 'completed';

  v_expected := v_quarantine.expected_tombstone_count;
  IF v_expected IS NULL OR v_actual <> v_expected OR v_unapplied <> 0
    OR v_unbound <> 0 OR v_pending_targets <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_replay_reconciliation_incomplete';
  END IF;

  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.finalize_account_restore_replay_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_account_restore_replay_target_v2(text,text,text,text,bigint,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_replay_disposition_v2(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_account_restore_replay_flow_state_v2(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_account_restore_replay_auth_deleted_v2(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_restore_replay_v2(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_release_check_v2(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v2(text,text,text) TO service_role;

COMMIT;
