-- Durable account-closure persistence, transactional outbox and restore quarantine.
-- R42 staging / disposable local CI only. No Auth deletion or external side effect is performed here.
BEGIN;

CREATE TABLE IF NOT EXISTS private.account_closure_category_catalog (
  category_key text PRIMARY KEY,
  environment_scope text NOT NULL CHECK (environment_scope IN ('production','device','staging_only','external')),
  required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO private.account_closure_category_catalog(category_key, environment_scope) VALUES
  ('auth_identity','production'),
  ('profile','production'),
  ('cloud_workspace','production'),
  ('parent_managed_device_state','device'),
  ('ordinary_device_preferences','device'),
  ('device_unscoped_resource_state','device'),
  ('ask_usage','production'),
  ('entitlements','production'),
  ('paypal_subscription_metadata','production'),
  ('institutional_access_request','production'),
  ('provider_directory_submission','production'),
  ('resource_contribution_submission','production'),
  ('tenant_relationships','staging_only'),
  ('learning_evidence_and_consent','staging_only'),
  ('age_assurance_records','staging_only'),
  ('shared_catalogue','production'),
  ('outbound_events','production'),
  ('paypal_webhook_ledger','production'),
  ('managed_auth_security_artifacts','production'),
  ('runtime_logs','external'),
  ('external_ai_processors','external'),
  ('storage_and_backups','external')
ON CONFLICT (category_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS private.account_subject_refs (
  subject_ref text PRIMARY KEY DEFAULT ('sub_' || replace(gen_random_uuid()::text, '-', '')),
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  binding_state text NOT NULL DEFAULT 'active' CHECK (binding_state IN ('active','detached')),
  closure_epoch bigint NOT NULL DEFAULT 0 CHECK (closure_epoch >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  detached_at timestamptz,
  CONSTRAINT account_subject_ref_format CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  CONSTRAINT account_subject_binding_state CHECK (
    (binding_state = 'active' AND auth_user_id IS NOT NULL AND detached_at IS NULL)
    OR (binding_state = 'detached' AND auth_user_id IS NULL AND detached_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS account_subject_refs_auth_user_active_idx
  ON private.account_subject_refs(auth_user_id) WHERE auth_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS private.account_closure_operations (
  closure_id text PRIMARY KEY DEFAULT ('clo_' || replace(gen_random_uuid()::text, '-', '')),
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  idempotency_key_hash text NOT NULL CHECK (idempotency_key_hash ~ '^[a-f0-9]{64}$'),
  policy_version text NOT NULL CHECK (policy_version = '1.1.0'),
  state text NOT NULL DEFAULT 'requested' CHECK (state IN (
    'requested','verified','activity_frozen','export_prepared','billing_resolved',
    'primary_data_disposition','processor_disposition_pending','backup_expiry_pending',
    'closed_with_receipt','blocked','failed','cancelled'
  )),
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  last_event_id text,
  resume_state text,
  blocker_code text,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz,
  CONSTRAINT account_closure_id_format CHECK (closure_id ~ '^clo_[A-Za-z0-9_-]{12,96}$'),
  CONSTRAINT account_closure_resume_state CHECK (
    resume_state IS NULL OR resume_state IN (
      'requested','verified','activity_frozen','export_prepared','billing_resolved',
      'primary_data_disposition','processor_disposition_pending','backup_expiry_pending'
    )
  ),
  UNIQUE(subject_ref, idempotency_key_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS account_closure_one_open_per_subject_idx
  ON private.account_closure_operations(subject_ref)
  WHERE state NOT IN ('closed_with_receipt','failed','cancelled');

CREATE TABLE IF NOT EXISTS private.account_closure_events (
  event_id text PRIMARY KEY,
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence >= 1),
  from_state text,
  to_state text NOT NULL,
  actor_ref text NOT NULL CHECK (actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  blocker_code text,
  reason_code text,
  resolution_ref text,
  receipt_ref text,
  details_digest text CHECK (details_digest IS NULL OR details_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT account_closure_event_id_format CHECK (event_id ~ '^evt_[A-Za-z0-9_-]{12,96}$'),
  UNIQUE(closure_id, sequence)
);
CREATE INDEX IF NOT EXISTS account_closure_events_closure_sequence_idx
  ON private.account_closure_events(closure_id, sequence);

CREATE TABLE IF NOT EXISTS private.account_closure_dispositions (
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('completed','pending','retained','not_applicable','unverified','failed')),
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  retention_basis_code text CHECK (retention_basis_code IS NULL OR retention_basis_code IN (
    'legal_requirement','provider_backup_expiry','owner_approved_policy'
  )),
  retention_until timestamptz,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(closure_id, category_key),
  CHECK (
    (status IN ('completed','not_applicable') AND evidence_ref IS NOT NULL
      AND retention_basis_code IS NULL AND retention_until IS NULL)
    OR (status = 'retained' AND evidence_ref IS NOT NULL
      AND retention_basis_code IS NOT NULL AND retention_until IS NOT NULL)
    OR (status IN ('pending','unverified','failed') AND retention_basis_code IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS private.account_closure_disposition_events (
  event_id text PRIMARY KEY CHECK (event_id ~ '^evt_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL,
  category_key text NOT NULL,
  prior_status text,
  next_status text NOT NULL,
  prior_revision bigint,
  next_revision bigint NOT NULL,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  actor_ref text NOT NULL CHECK (actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (closure_id, category_key)
    REFERENCES private.account_closure_dispositions(closure_id, category_key) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS private.account_closure_outbox (
  outbox_id text PRIMARY KEY DEFAULT ('out_' || replace(gen_random_uuid()::text, '-', '')),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  category_key text NOT NULL REFERENCES private.account_closure_category_catalog(category_key) ON DELETE RESTRICT,
  destination text NOT NULL CHECK (destination IN (
    'paypal_subscription_cancel','processor_disposition','log_disposition',
    'backup_inventory','tombstone_publish','completion_receipt'
  )),
  idempotency_key_hash text NOT NULL CHECK (idempotency_key_hash ~ '^[a-f0-9]{64}$'),
  payload_ref text NOT NULL CHECK (payload_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','leased','processed','retryable_failure','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_owner text CHECK (lease_owner IS NULL OR lease_owner ~ '^worker_[A-Za-z0-9_-]{12,96}$'),
  lease_expires_at timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(closure_id, destination, idempotency_key_hash),
  CHECK (
    (state = 'leased' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (state <> 'leased' AND lease_owner IS NULL AND lease_expires_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_outbox_ready_idx
  ON private.account_closure_outbox(state, next_attempt_at, created_at);

CREATE TABLE IF NOT EXISTS private.account_closure_backup_inventories (
  closure_id text PRIMARY KEY REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  inventory_complete boolean NOT NULL DEFAULT false,
  no_preclosure_backups_attested boolean NOT NULL DEFAULT false,
  inventory_evidence_ref text CHECK (inventory_evidence_ref IS NULL OR inventory_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  inventoried_at timestamptz,
  actor_ref text CHECK (actor_ref IS NULL OR actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  CHECK (no_preclosure_backups_attested = false OR inventory_complete = true)
);

CREATE TABLE IF NOT EXISTS private.account_closure_backup_snapshots (
  snapshot_ref text PRIMARY KEY CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  provider_code text NOT NULL CHECK (provider_code IN ('supabase','hostinger','customer_managed','other')),
  snapshot_created_at timestamptz NOT NULL,
  expires_at timestamptz,
  expiry_verified boolean NOT NULL DEFAULT false,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    (expiry_verified = true AND expires_at IS NOT NULL AND evidence_ref IS NOT NULL)
    OR (expiry_verified = false)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_backup_snapshots_closure_idx
  ON private.account_closure_backup_snapshots(closure_id, expires_at);

CREATE TABLE IF NOT EXISTS private.account_closure_assurance_evidence (
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  assurance_key text NOT NULL CHECK (assurance_key IN (
    'primary_data_disposition','provider_disposition','log_disposition',
    'backup_expiry','tombstone_replay'
  )),
  verified boolean NOT NULL DEFAULT true CHECK (verified = true),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}
);

CREATE TABLE IF NOT EXISTS private.account_closure_tombstone_sidecars (
  tombstone_ref text PRIMARY KEY CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  external_store_code text NOT NULL CHECK (external_store_code IN (
    'dropbox','cloudflare_r2','aws_s3_object_lock','other_external'
  )),
  external_account_ref text NOT NULL CHECK (external_account_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  external_object_ref text NOT NULL CHECK (external_object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{2,511}$'),
  encryption_algorithm text NOT NULL CHECK (encryption_algorithm = 'AES-256-GCM'),
  encryption_key_ref text NOT NULL CHECK (encryption_key_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  immutable_storage_verified boolean NOT NULL DEFAULT false,
  readback_verified boolean NOT NULL DEFAULT false,
  retention_until timestamptz NOT NULL,
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (retention_until > created_at),
  CHECK (
    (immutable_storage_verified = true AND readback_verified = true AND verified_at IS NOT NULL)
    OR (verified_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_tombstone_sidecars_closure_idx
  ON private.account_closure_tombstone_sidecars(closure_id, retention_until DESC);

CREATE TABLE IF NOT EXISTS private.account_closure_completion_receipts (
  receipt_ref text PRIMARY KEY CHECK (receipt_ref ~ '^rcpt_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL UNIQUE REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  overall_status text NOT NULL CHECK (overall_status IN ('completed','completed_with_retention')),
  all_data_erased_claim_allowed boolean NOT NULL,
  policy_version text NOT NULL CHECK (policy_version = '1.1.0'),
  category_count integer NOT NULL CHECK (category_count = 22),
  receipt_body jsonb NOT NULL CHECK (jsonb_typeof(receipt_body) = 'object'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at >= created_at + interval '365 days'),
  CHECK (
    (overall_status = 'completed' AND all_data_erased_claim_allowed = true)
    OR (overall_status = 'completed_with_retention' AND all_data_erased_claim_allowed = false)
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_quarantines (
  restore_ref text PRIMARY KEY CHECK (restore_ref ~ '^rst_[A-Za-z0-9_-]{12,96}$'),
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','released','blocked')),
  traffic_enabled boolean NOT NULL DEFAULT false,
  provider_egress_blocked boolean NOT NULL DEFAULT true,
  expected_tombstone_count integer,
  sidecar_manifest_sha256 text CHECK (sidecar_manifest_sha256 IS NULL OR sidecar_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  sidecar_manifest_evidence_ref text CHECK (sidecar_manifest_evidence_ref IS NULL OR sidecar_manifest_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  sidecar_manifest_verified boolean NOT NULL DEFAULT false,
  quarantine_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz,
  release_actor_ref text CHECK (release_actor_ref IS NULL OR release_actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  release_evidence_ref text CHECK (release_evidence_ref IS NULL OR release_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  CHECK (state <> 'released' OR (traffic_enabled = true AND provider_egress_blocked = false AND released_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_tombstone_replays (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  disposition_applied boolean NOT NULL DEFAULT false,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  replayed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref, tombstone_ref),
  CHECK (disposition_applied = false OR evidence_ref IS NOT NULL)
);

ALTER TABLE private.account_closure_category_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_subject_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_disposition_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_assurance_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_tombstone_sidecars ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_completion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_quarantines ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_tombstone_replays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_closure_category_catalog,
  private.account_subject_refs, private.account_closure_operations,
  private.account_closure_events, private.account_closure_dispositions,
  private.account_closure_disposition_events, private.account_closure_outbox,
  private.account_closure_backup_inventories, private.account_closure_backup_snapshots,
  private.account_closure_assurance_evidence, private.account_closure_tombstone_sidecars,
  private.account_closure_completion_receipts, private.account_restore_quarantines,
  private.account_restore_tombstone_replays
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON private.account_closure_category_catalog TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_subject_refs TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_operations TO service_role;
GRANT SELECT, INSERT ON private.account_closure_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_dispositions TO service_role;
GRANT SELECT, INSERT ON private.account_closure_disposition_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_backup_inventories TO service_role;
GRANT SELECT, INSERT ON private.account_closure_backup_snapshots TO service_role;
GRANT SELECT, INSERT ON private.account_closure_assurance_evidence TO service_role;
GRANT SELECT, INSERT ON private.account_closure_tombstone_sidecars TO service_role;
GRANT SELECT, INSERT ON private.account_closure_completion_receipts TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_restore_quarantines TO service_role;
GRANT SELECT, INSERT ON private.account_restore_tombstone_replays TO service_role;

REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
  private.account_closure_events, private.account_closure_disposition_events,
  private.account_closure_backup_snapshots, private.account_closure_tombstone_sidecars,
  private.account_closure_assurance_evidence, private.account_closure_completion_receipts,
  private.account_restore_tombstone_replays
FROM service_role;

CREATE OR REPLACE FUNCTION public.create_account_closure_request_v1(
  p_auth_user_id uuid,
  p_idempotency_key_hash text
)
RETURNS TABLE(closure_id text, subject_ref text, lifecycle_state text, lifecycle_version bigint, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_subject text;
  v_closure text;
  v_event text;
  v_actor text;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_request';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_auth_user_id::text, 0));
  INSERT INTO private.account_subject_refs(auth_user_id)
  VALUES (p_auth_user_id)
  ON CONFLICT (auth_user_id) WHERE auth_user_id IS NOT NULL DO NOTHING;
  SELECT s.subject_ref INTO v_subject
  FROM private.account_subject_refs s
  WHERE s.auth_user_id = p_auth_user_id AND s.binding_state = 'active'
  FOR UPDATE;
  IF v_subject IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'account_subject_binding_unavailable';
  END IF;
  SELECT o.closure_id, o.state, o.version
  INTO closure_id, lifecycle_state, lifecycle_version
  FROM private.account_closure_operations o
  WHERE o.subject_ref = v_subject AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN
    subject_ref := v_subject;
    duplicate := true;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.account_closure_operations o
    WHERE o.subject_ref = v_subject
      AND o.state NOT IN ('closed_with_receipt','failed','cancelled')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'another_closure_request_is_open';
  END IF;

  v_closure := 'clo_' || replace(gen_random_uuid()::text, '-', '');
  v_event := 'evt_' || replace(gen_random_uuid()::text, '-', '');
  v_actor := 'actor_system_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO private.account_closure_operations(
    closure_id, subject_ref, idempotency_key_hash, policy_version, state, version
  ) VALUES (v_closure, v_subject, p_idempotency_key_hash, '1.1.0', 'requested', 1);
  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref
  ) VALUES (v_event, v_closure, 1, NULL, 'requested', v_actor);
  INSERT INTO private.account_closure_dispositions(closure_id, category_key)
  SELECT v_closure, c.category_key
  FROM private.account_closure_category_catalog c
  WHERE c.required = true
  ORDER BY c.category_key;

  closure_id := v_closure;
  subject_ref := v_subject;
  lifecycle_state := 'requested';
  lifecycle_version := 1;
  duplicate := false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_event_id text,
  p_to_state text,
  p_actor_ref text,
  p_evidence_ref text,
  p_blocker_code text DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_resolution_ref text DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_state text, current_version bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_next text;
  v_resume text;
  v_blocker text;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_transition';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_events e WHERE e.event_id = p_event_id AND e.closure_id = p_closure_id) THEN
    applied := false; duplicate := true; current_state := v_row.state; current_version := v_row.version;
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_version_conflict';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_state_is_terminal';
  END IF;

  v_resume := NULL;
  v_blocker := NULL;
  IF p_to_state = 'blocked' THEN
    IF v_row.state IN ('blocked','closed_with_receipt','failed','cancelled') OR p_blocker_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_blocked_transition';
    END IF;
    v_resume := v_row.state;
    v_blocker := p_blocker_code;
  ELSIF v_row.state = 'blocked' THEN
    IF p_to_state = 'failed' OR p_to_state = 'cancelled' THEN
      IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
      END IF;
    ELSIF p_to_state IS DISTINCT FROM v_row.resume_state
      OR p_resolution_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'blocked_closure_resolution_required';
    END IF;
  ELSIF p_to_state IN ('failed','cancelled') THEN
    IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
    END IF;
  ELSE
    v_next := CASE v_row.state
      WHEN 'requested' THEN 'verified'
      WHEN 'verified' THEN 'activity_frozen'
      WHEN 'activity_frozen' THEN 'export_prepared'
      WHEN 'export_prepared' THEN 'billing_resolved'
      WHEN 'billing_resolved' THEN 'primary_data_disposition'
      WHEN 'primary_data_disposition' THEN 'processor_disposition_pending'
      WHEN 'processor_disposition_pending' THEN 'backup_expiry_pending'
      ELSE NULL
    END;
    IF p_to_state IS DISTINCT FROM v_next OR p_to_state = 'closed_with_receipt' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'non_monotonic_or_skipped_closure_transition';
    END IF;
  END IF;

  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref, evidence_ref,
    blocker_code, reason_code, resolution_ref
  ) VALUES (
    p_event_id, p_closure_id, v_row.version + 1, v_row.state, p_to_state, p_actor_ref,
    p_evidence_ref, v_blocker, p_reason_code, p_resolution_ref
  );
  UPDATE private.account_closure_operations
  SET state = p_to_state,
      version = version + 1,
      last_event_id = p_event_id,
      resume_state = v_resume,
      blocker_code = v_blocker,
      updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id;
  applied := true; duplicate := false; current_state := p_to_state; current_version := v_row.version + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_account_closure_disposition_v1(
  p_closure_id text,
  p_category_key text,
  p_expected_revision bigint,
  p_event_id text,
  p_status text,
  p_actor_ref text,
  p_evidence_ref text DEFAULT NULL,
  p_retention_basis_code text DEFAULT NULL,
  p_retention_until timestamptz DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_revision bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_dispositions%rowtype;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_status NOT IN ('completed','pending','retained','not_applicable','unverified','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_disposition';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.account_closure_disposition_events e
    WHERE e.event_id = p_event_id AND e.closure_id = p_closure_id AND e.category_key = p_category_key
  ) THEN
    SELECT d.revision INTO current_revision FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key;
    applied := false; duplicate := true; RETURN NEXT; RETURN;
  ELSIF EXISTS (
    SELECT 1 FROM private.account_closure_disposition_events e WHERE e.event_id = p_event_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'closure_disposition_event_id_collision';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_dispositions d
  WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_category_not_found'; END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_disposition_revision_conflict';
  END IF;
  IF p_status IN ('completed','not_applicable') AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' OR p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'completed_disposition_requires_evidence_only';
  END IF;
  IF p_status = 'retained' AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR p_retention_basis_code NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
      OR p_retention_until IS NULL OR p_retention_until <= clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'retained_disposition_requires_approved_basis_and_expiry';
  END IF;
  IF p_status IN ('pending','unverified','failed') AND
    (p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unresolved_disposition_cannot_set_retention';
  END IF;
  UPDATE private.account_closure_dispositions
  SET status = p_status, evidence_ref = p_evidence_ref,
      retention_basis_code = p_retention_basis_code, retention_until = p_retention_until,
      revision = revision + 1, updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id AND category_key = p_category_key;
  INSERT INTO private.account_closure_disposition_events(
    event_id, closure_id, category_key, prior_status, next_status,
    prior_revision, next_revision, evidence_ref, actor_ref
  ) VALUES (
    p_event_id, p_closure_id, p_category_key, v_row.status, p_status,
    v_row.revision, v_row.revision + 1, p_evidence_ref, p_actor_ref
  );
  applied := true; duplicate := false; current_revision := v_row.revision + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype; v_id text;
BEGIN
  IF p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_destination NOT IN ('paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory','tombstone_publish','completion_receipt')
    OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_outbox_task';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations WHERE closure_id = p_closure_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  SELECT o.outbox_id INTO v_id FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.destination = p_destination
    AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN outbox_id := v_id; duplicate := true; RETURN NEXT; RETURN; END IF;
  INSERT INTO private.account_closure_outbox(
    closure_id, subject_ref, category_key, destination,
    idempotency_key_hash, payload_ref, max_attempts
  ) VALUES (
    p_closure_id, v_row.subject_ref, p_category_key, p_destination,
    p_idempotency_key_hash, p_payload_ref, p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;
  duplicate := false; RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_account_closure_outbox_v1(
  p_worker_ref text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF private.account_closure_outbox
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  IF p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_lease_seconds NOT BETWEEN 5 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_lease';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = 'failed', lease_owner = NULL, lease_expires_at = NULL,
      last_error_code = 'lease_expired_max_attempts',
      version = version + 1, updated_at = clock_timestamp()
  WHERE state = 'leased' AND lease_expires_at <= clock_timestamp()
    AND attempts >= max_attempts;
  SELECT * INTO v_row FROM private.account_closure_outbox o
  WHERE (
      (o.state IN ('pending','retryable_failure') AND o.next_attempt_at <= clock_timestamp())
      OR (o.state = 'leased' AND o.lease_expires_at <= clock_timestamp())
    )
    AND o.attempts < o.max_attempts
  ORDER BY o.next_attempt_at, o.created_at
  LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE private.account_closure_outbox
  SET state = 'leased', attempts = attempts + 1, version = version + 1,
      lease_owner = p_worker_ref,
      lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
      updated_at = clock_timestamp()
  WHERE private.account_closure_outbox.outbox_id = v_row.outbox_id
  RETURNING * INTO v_row;
  RETURN NEXT v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_account_closure_outbox_v1(
  p_outbox_id text,
  p_expected_version bigint,
  p_worker_ref text,
  p_outcome text,
  p_error_code text DEFAULT NULL,
  p_next_attempt_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_outbox
  WHERE outbox_id = p_outbox_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'leased' OR v_row.version <> p_expected_version
    OR v_row.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_row.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'outbox_lease_not_owned_or_expired';
  END IF;
  IF p_outcome NOT IN ('processed','retryable_failure','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_outcome';
  END IF;
  IF p_outcome <> 'processed' AND (p_error_code IS NULL OR p_error_code !~ '^[a-z][a-z0-9_]{0,63}
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'normalized_outbox_error_code_required';
  END IF;
  IF p_outcome = 'retryable_failure' AND
    (p_next_attempt_at IS NULL OR v_row.attempts >= v_row.max_attempts) THEN
    p_outcome := 'failed';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = p_outcome,
      next_attempt_at = COALESCE(p_next_attempt_at, next_attempt_at),
      last_error_code = CASE WHEN p_outcome = 'processed' THEN NULL ELSE p_error_code END,
      lease_owner = NULL, lease_expires_at = NULL,
      version = version + 1, updated_at = clock_timestamp()
  WHERE outbox_id = p_outbox_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attest_account_restore_sidecar_manifest_v1(
  p_restore_ref text,
  p_expected_tombstone_count integer,
  p_manifest_sha256 text,
  p_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_tombstone_count < 0
    OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_sidecar_manifest';
  END IF;
  UPDATE private.account_restore_quarantines
  SET expected_tombstone_count = p_expected_tombstone_count,
      sidecar_manifest_sha256 = p_manifest_sha256,
      sidecar_manifest_evidence_ref = p_evidence_ref,
      sidecar_manifest_verified = true
  WHERE restore_ref = p_restore_ref AND state = 'quarantined'
    AND traffic_enabled = false AND provider_egress_blocked = true;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_quarantined'; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_account_restore_quarantine_v1(
  p_restore_ref text,
  p_snapshot_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_reference';
  END IF;
  INSERT INTO private.account_restore_quarantines(restore_ref,snapshot_ref)
  VALUES(p_restore_ref,p_snapshot_ref);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_tombstone_replay_v1(
  p_restore_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_disposition_applied boolean,
  p_evidence_ref text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch < 1
    OR (p_disposition_applied AND p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_replay';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines q
    WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
      AND q.traffic_enabled = false AND q.provider_egress_blocked = true
      AND q.sidecar_manifest_verified = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_sidecar_must_be_verified_before_replay';
  END IF;
  INSERT INTO private.account_restore_tombstone_replays(
    restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,evidence_ref
  ) VALUES (
    p_restore_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,p_disposition_applied,p_evidence_ref
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v1(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text,
  p_auth_verified boolean,
  p_rls_verified boolean,
  p_foreign_keys_verified boolean,
  p_billing_links_verified boolean,
  p_export_disabled_verified boolean,
  p_provider_egress_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_expected integer; v_actual integer; v_unapplied integer;
BEGIN
  IF p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;
  SELECT q.expected_tombstone_count INTO v_expected
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
    AND q.traffic_enabled = false AND q.provider_egress_blocked = true
    AND q.sidecar_manifest_verified = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing'; END IF;
  SELECT count(*), count(*) FILTER (WHERE r.disposition_applied = false)
    INTO v_actual, v_unapplied
  FROM private.account_restore_tombstone_replays r WHERE r.restore_ref = p_restore_ref;
  IF v_actual <> v_expected OR v_unapplied <> 0
    OR NOT (p_auth_verified AND p_rls_verified AND p_foreign_keys_verified
      AND p_billing_links_verified AND p_export_disabled_verified AND p_provider_egress_verified) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_validation_incomplete';
  END IF;
  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_receipt_ref text,
  p_actor_ref text,
  p_evidence_ref text
)
RETURNS TABLE(overall_status text, all_data_erased_claim_allowed boolean, receipt_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_category_count integer;
  v_unresolved integer;
  v_retained integer;
  v_assurance_count integer;
  v_assurance_bad integer;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_snapshot_count integer;
  v_unverified_expiry integer;
  v_required_retention timestamptz;
  v_sidecar private.account_closure_tombstone_sidecars%rowtype;
  v_pending_outbox integer;
  v_body jsonb;
  v_hash text;
  v_complete boolean;
BEGIN
  IF p_receipt_ref !~ '^rcpt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_receipt_reference';
  END IF;
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'backup_expiry_pending'
    OR v_closure.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_finalization_state_or_version_conflict';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.status IN ('pending','unverified','failed')),
         count(*) FILTER (WHERE d.status = 'retained')
  INTO v_category_count, v_unresolved, v_retained
  FROM private.account_closure_dispositions d WHERE d.closure_id = p_closure_id;
  IF v_category_count <> 22 OR v_unresolved <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_category_dispositions_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a.verified = false OR a.evidence_ref IS NULL)
  INTO v_assurance_count, v_assurance_bad
  FROM private.account_closure_assurance_evidence a WHERE a.closure_id = p_closure_id;
  IF v_assurance_count <> 5 OR v_assurance_bad <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_cross_system_assurance_incomplete';
  END IF;
  SELECT * INTO v_inventory FROM private.account_closure_backup_inventories
  WHERE closure_id = p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL
    OR (v_inventory.no_preclosure_backups_attested AND EXISTS (
      SELECT 1 FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_backup_inventory_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE s.expiry_verified = false OR s.expires_at IS NULL OR s.evidence_ref IS NULL),
         max(s.expires_at)
  INTO v_snapshot_count, v_unverified_expiry, v_required_retention
  FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id;
  IF v_snapshot_count = 0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'empty_backup_inventory_not_attested';
  END IF;
  IF v_unverified_expiry <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'backup_expiry_unverified';
  END IF;
  v_required_retention := greatest(coalesce(v_required_retention, v_closure.requested_at), v_closure.requested_at)
    + interval '30 days';
  SELECT * INTO v_sidecar FROM private.account_closure_tombstone_sidecars s
  WHERE s.closure_id = p_closure_id
    AND s.immutable_storage_verified = true AND s.readback_verified = true
    AND s.verified_at IS NOT NULL AND s.retention_until >= v_required_retention
  ORDER BY s.verified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'independent_encrypted_tombstone_sidecar_not_verified';
  END IF;
  IF clock_timestamp() < v_required_retention AND NOT EXISTS (
    SELECT 1 FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id
      AND d.category_key = 'storage_and_backups'
      AND d.status = 'retained'
      AND d.retention_until >= v_required_retention
      AND d.retention_basis_code = 'provider_backup_expiry'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'preclosure_backup_retention_must_be_disclosed';
  END IF;
  SELECT count(*) INTO v_pending_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.state NOT IN ('processed','cancelled');
  IF v_pending_outbox <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_outbox_work_unresolved';
  END IF;

  v_complete := v_retained = 0 AND clock_timestamp() >= v_required_retention;
  overall_status := CASE WHEN v_complete THEN 'completed' ELSE 'completed_with_retention' END;
  all_data_erased_claim_allowed := v_complete;
  SELECT jsonb_build_object(
    'schemaVersion','1.1.0',
    'closureRef',v_closure.closure_id,
    'policyVersion',v_closure.policy_version,
    'overallStatus',overall_status,
    'allDataErasedClaimAllowed',all_data_erased_claim_allowed,
    'categoryDispositions',(
      SELECT jsonb_agg(jsonb_build_object(
        'category',d.category_key,'status',d.status,'evidenceRef',d.evidence_ref,
        'retentionBasisCode',d.retention_basis_code,'retentionUntil',d.retention_until
      ) ORDER BY d.category_key)
      FROM private.account_closure_dispositions d WHERE d.closure_id=p_closure_id
    ),
    'backupRetentionUntil',v_required_retention,
    'tombstoneRef',v_sidecar.tombstone_ref,
    'tombstoneStorage',v_sidecar.external_store_code,
    'tombstoneEvidenceRef',v_sidecar.evidence_ref,
    'assuranceEvidence',(
      SELECT jsonb_agg(jsonb_build_object(
        'assurance',a.assurance_key,'evidenceRef',a.evidence_ref
      ) ORDER BY a.assurance_key)
      FROM private.account_closure_assurance_evidence a WHERE a.closure_id=p_closure_id
    ),
    'issuedAt',clock_timestamp()
  ) INTO v_body;
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_completion_receipts(
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    p_receipt_ref,p_closure_id,overall_status,all_data_erased_claim_allowed,
    v_closure.policy_version,22,v_body,v_hash,clock_timestamp()+interval '365 days'+interval '1 second'
  );
  INSERT INTO private.account_closure_events(
    event_id,closure_id,sequence,from_state,to_state,actor_ref,evidence_ref,receipt_ref,details_digest
  ) VALUES (
    'evt_'||replace(gen_random_uuid()::text,'-',''),
    p_closure_id,v_closure.version+1,v_closure.state,'closed_with_receipt',
    p_actor_ref,p_evidence_ref,p_receipt_ref,v_hash
  );
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,
      updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE closure_id=p_closure_id;
  receipt_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_closed_account_subject_ref_v1(
  p_closure_id text,
  p_expected_version bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'closed_with_receipt' OR v_row.version <> p_expected_version
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_closure_receipt_required_before_identity_detachment';
  END IF;
  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_row.subject_ref AND binding_state='active' AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'active_account_subject_binding_not_found';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_account_closure_request_v1(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_account_restore_quarantine_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.create_account_closure_request_v1(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_account_restore_quarantine_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) TO service_role;

COMMIT;
),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_ref text NOT NULL CHECK (actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}
);

CREATE TABLE IF NOT EXISTS private.account_closure_tombstone_sidecars (
  tombstone_ref text PRIMARY KEY CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  external_store_code text NOT NULL CHECK (external_store_code IN (
    'dropbox','cloudflare_r2','aws_s3_object_lock','other_external'
  )),
  external_account_ref text NOT NULL CHECK (external_account_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  external_object_ref text NOT NULL CHECK (external_object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{2,511}$'),
  encryption_algorithm text NOT NULL CHECK (encryption_algorithm = 'AES-256-GCM'),
  encryption_key_ref text NOT NULL CHECK (encryption_key_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  immutable_storage_verified boolean NOT NULL DEFAULT false,
  readback_verified boolean NOT NULL DEFAULT false,
  retention_until timestamptz NOT NULL,
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (retention_until > created_at),
  CHECK (
    (immutable_storage_verified = true AND readback_verified = true AND verified_at IS NOT NULL)
    OR (verified_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_tombstone_sidecars_closure_idx
  ON private.account_closure_tombstone_sidecars(closure_id, retention_until DESC);

CREATE TABLE IF NOT EXISTS private.account_closure_completion_receipts (
  receipt_ref text PRIMARY KEY CHECK (receipt_ref ~ '^rcpt_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL UNIQUE REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  overall_status text NOT NULL CHECK (overall_status IN ('completed','completed_with_retention')),
  all_data_erased_claim_allowed boolean NOT NULL,
  policy_version text NOT NULL CHECK (policy_version = '1.1.0'),
  category_count integer NOT NULL CHECK (category_count = 22),
  receipt_body jsonb NOT NULL CHECK (jsonb_typeof(receipt_body) = 'object'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at >= created_at + interval '365 days'),
  CHECK (
    (overall_status = 'completed' AND all_data_erased_claim_allowed = true)
    OR (overall_status = 'completed_with_retention' AND all_data_erased_claim_allowed = false)
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_quarantines (
  restore_ref text PRIMARY KEY CHECK (restore_ref ~ '^rst_[A-Za-z0-9_-]{12,96}$'),
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','released','blocked')),
  traffic_enabled boolean NOT NULL DEFAULT false,
  provider_egress_blocked boolean NOT NULL DEFAULT true,
  expected_tombstone_count integer,
  sidecar_manifest_sha256 text CHECK (sidecar_manifest_sha256 IS NULL OR sidecar_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  sidecar_manifest_evidence_ref text CHECK (sidecar_manifest_evidence_ref IS NULL OR sidecar_manifest_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  sidecar_manifest_verified boolean NOT NULL DEFAULT false,
  quarantine_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz,
  release_actor_ref text CHECK (release_actor_ref IS NULL OR release_actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  release_evidence_ref text CHECK (release_evidence_ref IS NULL OR release_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  CHECK (state <> 'released' OR (traffic_enabled = true AND provider_egress_blocked = false AND released_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_tombstone_replays (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  disposition_applied boolean NOT NULL DEFAULT false,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  replayed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref, tombstone_ref),
  CHECK (disposition_applied = false OR evidence_ref IS NOT NULL)
);

ALTER TABLE private.account_closure_category_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_subject_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_disposition_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_assurance_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_tombstone_sidecars ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_completion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_quarantines ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_tombstone_replays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_closure_category_catalog,
  private.account_subject_refs, private.account_closure_operations,
  private.account_closure_events, private.account_closure_dispositions,
  private.account_closure_disposition_events, private.account_closure_outbox,
  private.account_closure_backup_inventories, private.account_closure_backup_snapshots,
  private.account_closure_assurance_evidence, private.account_closure_tombstone_sidecars,
  private.account_closure_completion_receipts, private.account_restore_quarantines,
  private.account_restore_tombstone_replays
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON private.account_closure_category_catalog TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_subject_refs TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_operations TO service_role;
GRANT SELECT, INSERT ON private.account_closure_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_dispositions TO service_role;
GRANT SELECT, INSERT ON private.account_closure_disposition_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_backup_inventories TO service_role;
GRANT SELECT, INSERT ON private.account_closure_backup_snapshots TO service_role;
GRANT SELECT, INSERT ON private.account_closure_assurance_evidence TO service_role;
GRANT SELECT, INSERT ON private.account_closure_tombstone_sidecars TO service_role;
GRANT SELECT, INSERT ON private.account_closure_completion_receipts TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_restore_quarantines TO service_role;
GRANT SELECT, INSERT ON private.account_restore_tombstone_replays TO service_role;

REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
  private.account_closure_events, private.account_closure_disposition_events,
  private.account_closure_backup_snapshots, private.account_closure_tombstone_sidecars,
  private.account_closure_assurance_evidence, private.account_closure_completion_receipts,
  private.account_restore_tombstone_replays
FROM service_role;

CREATE OR REPLACE FUNCTION public.create_account_closure_request_v1(
  p_auth_user_id uuid,
  p_idempotency_key_hash text
)
RETURNS TABLE(closure_id text, subject_ref text, lifecycle_state text, lifecycle_version bigint, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_subject text;
  v_closure text;
  v_event text;
  v_actor text;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_request';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_auth_user_id::text, 0));
  INSERT INTO private.account_subject_refs(auth_user_id)
  VALUES (p_auth_user_id)
  ON CONFLICT (auth_user_id) WHERE auth_user_id IS NOT NULL DO NOTHING;
  SELECT s.subject_ref INTO v_subject
  FROM private.account_subject_refs s
  WHERE s.auth_user_id = p_auth_user_id AND s.binding_state = 'active'
  FOR UPDATE;
  IF v_subject IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'account_subject_binding_unavailable';
  END IF;
  SELECT o.closure_id, o.state, o.version
  INTO closure_id, lifecycle_state, lifecycle_version
  FROM private.account_closure_operations o
  WHERE o.subject_ref = v_subject AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN
    subject_ref := v_subject;
    duplicate := true;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.account_closure_operations o
    WHERE o.subject_ref = v_subject
      AND o.state NOT IN ('closed_with_receipt','failed','cancelled')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'another_closure_request_is_open';
  END IF;

  v_closure := 'clo_' || replace(gen_random_uuid()::text, '-', '');
  v_event := 'evt_' || replace(gen_random_uuid()::text, '-', '');
  v_actor := 'actor_system_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO private.account_closure_operations(
    closure_id, subject_ref, idempotency_key_hash, policy_version, state, version
  ) VALUES (v_closure, v_subject, p_idempotency_key_hash, '1.1.0', 'requested', 1);
  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref
  ) VALUES (v_event, v_closure, 1, NULL, 'requested', v_actor);
  INSERT INTO private.account_closure_dispositions(closure_id, category_key)
  SELECT v_closure, c.category_key
  FROM private.account_closure_category_catalog c
  WHERE c.required = true
  ORDER BY c.category_key;

  closure_id := v_closure;
  subject_ref := v_subject;
  lifecycle_state := 'requested';
  lifecycle_version := 1;
  duplicate := false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_event_id text,
  p_to_state text,
  p_actor_ref text,
  p_evidence_ref text,
  p_blocker_code text DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_resolution_ref text DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_state text, current_version bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_next text;
  v_resume text;
  v_blocker text;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_transition';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_events e WHERE e.event_id = p_event_id AND e.closure_id = p_closure_id) THEN
    applied := false; duplicate := true; current_state := v_row.state; current_version := v_row.version;
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_version_conflict';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_state_is_terminal';
  END IF;

  v_resume := NULL;
  v_blocker := NULL;
  IF p_to_state = 'blocked' THEN
    IF v_row.state IN ('blocked','closed_with_receipt','failed','cancelled') OR p_blocker_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_blocked_transition';
    END IF;
    v_resume := v_row.state;
    v_blocker := p_blocker_code;
  ELSIF v_row.state = 'blocked' THEN
    IF p_to_state = 'failed' OR p_to_state = 'cancelled' THEN
      IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
      END IF;
    ELSIF p_to_state IS DISTINCT FROM v_row.resume_state
      OR p_resolution_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'blocked_closure_resolution_required';
    END IF;
  ELSIF p_to_state IN ('failed','cancelled') THEN
    IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
    END IF;
  ELSE
    v_next := CASE v_row.state
      WHEN 'requested' THEN 'verified'
      WHEN 'verified' THEN 'activity_frozen'
      WHEN 'activity_frozen' THEN 'export_prepared'
      WHEN 'export_prepared' THEN 'billing_resolved'
      WHEN 'billing_resolved' THEN 'primary_data_disposition'
      WHEN 'primary_data_disposition' THEN 'processor_disposition_pending'
      WHEN 'processor_disposition_pending' THEN 'backup_expiry_pending'
      ELSE NULL
    END;
    IF p_to_state IS DISTINCT FROM v_next OR p_to_state = 'closed_with_receipt' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'non_monotonic_or_skipped_closure_transition';
    END IF;
  END IF;

  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref, evidence_ref,
    blocker_code, reason_code, resolution_ref
  ) VALUES (
    p_event_id, p_closure_id, v_row.version + 1, v_row.state, p_to_state, p_actor_ref,
    p_evidence_ref, v_blocker, p_reason_code, p_resolution_ref
  );
  UPDATE private.account_closure_operations
  SET state = p_to_state,
      version = version + 1,
      last_event_id = p_event_id,
      resume_state = v_resume,
      blocker_code = v_blocker,
      updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id;
  applied := true; duplicate := false; current_state := p_to_state; current_version := v_row.version + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_account_closure_disposition_v1(
  p_closure_id text,
  p_category_key text,
  p_expected_revision bigint,
  p_event_id text,
  p_status text,
  p_actor_ref text,
  p_evidence_ref text DEFAULT NULL,
  p_retention_basis_code text DEFAULT NULL,
  p_retention_until timestamptz DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_revision bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_dispositions%rowtype;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_status NOT IN ('completed','pending','retained','not_applicable','unverified','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_disposition';
  END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_disposition_events e WHERE e.event_id = p_event_id) THEN
    SELECT d.revision INTO current_revision FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key;
    applied := false; duplicate := true; RETURN NEXT; RETURN;
  END IF;
  SELECT * INTO v_row FROM private.account_closure_dispositions d
  WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_category_not_found'; END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_disposition_revision_conflict';
  END IF;
  IF p_status IN ('completed','not_applicable') AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' OR p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'completed_disposition_requires_evidence_only';
  END IF;
  IF p_status = 'retained' AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR p_retention_basis_code NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
      OR p_retention_until IS NULL OR p_retention_until <= clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'retained_disposition_requires_approved_basis_and_expiry';
  END IF;
  IF p_status IN ('pending','unverified','failed') AND
    (p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unresolved_disposition_cannot_set_retention';
  END IF;
  UPDATE private.account_closure_dispositions
  SET status = p_status, evidence_ref = p_evidence_ref,
      retention_basis_code = p_retention_basis_code, retention_until = p_retention_until,
      revision = revision + 1, updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id AND category_key = p_category_key;
  INSERT INTO private.account_closure_disposition_events(
    event_id, closure_id, category_key, prior_status, next_status,
    prior_revision, next_revision, evidence_ref, actor_ref
  ) VALUES (
    p_event_id, p_closure_id, p_category_key, v_row.status, p_status,
    v_row.revision, v_row.revision + 1, p_evidence_ref, p_actor_ref
  );
  applied := true; duplicate := false; current_revision := v_row.revision + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype; v_id text;
BEGIN
  IF p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_destination NOT IN ('paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory','tombstone_publish','completion_receipt')
    OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_outbox_task';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations WHERE closure_id = p_closure_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  SELECT o.outbox_id INTO v_id FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.destination = p_destination
    AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN outbox_id := v_id; duplicate := true; RETURN NEXT; RETURN; END IF;
  INSERT INTO private.account_closure_outbox(
    closure_id, subject_ref, category_key, destination,
    idempotency_key_hash, payload_ref, max_attempts
  ) VALUES (
    p_closure_id, v_row.subject_ref, p_category_key, p_destination,
    p_idempotency_key_hash, p_payload_ref, p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;
  duplicate := false; RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_account_closure_outbox_v1(
  p_worker_ref text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF private.account_closure_outbox
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  IF p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_lease_seconds NOT BETWEEN 5 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_lease';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_outbox o
  WHERE o.state IN ('pending','retryable_failure')
    AND o.next_attempt_at <= clock_timestamp()
    AND o.attempts < o.max_attempts
  ORDER BY o.next_attempt_at, o.created_at
  LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE private.account_closure_outbox
  SET state = 'leased', attempts = attempts + 1, version = version + 1,
      lease_owner = p_worker_ref,
      lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
      updated_at = clock_timestamp()
  WHERE private.account_closure_outbox.outbox_id = v_row.outbox_id
  RETURNING * INTO v_row;
  RETURN NEXT v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_account_closure_outbox_v1(
  p_outbox_id text,
  p_expected_version bigint,
  p_worker_ref text,
  p_outcome text,
  p_error_code text DEFAULT NULL,
  p_next_attempt_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_outbox
  WHERE outbox_id = p_outbox_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'leased' OR v_row.version <> p_expected_version
    OR v_row.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_row.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'outbox_lease_not_owned_or_expired';
  END IF;
  IF p_outcome NOT IN ('processed','retryable_failure','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_outcome';
  END IF;
  IF p_outcome <> 'processed' AND p_error_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'normalized_outbox_error_code_required';
  END IF;
  IF p_outcome = 'retryable_failure' AND
    (p_next_attempt_at IS NULL OR v_row.attempts >= v_row.max_attempts) THEN
    p_outcome := 'failed';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = p_outcome,
      next_attempt_at = COALESCE(p_next_attempt_at, next_attempt_at),
      last_error_code = CASE WHEN p_outcome = 'processed' THEN NULL ELSE p_error_code END,
      lease_owner = NULL, lease_expires_at = NULL,
      version = version + 1, updated_at = clock_timestamp()
  WHERE outbox_id = p_outbox_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attest_account_restore_sidecar_manifest_v1(
  p_restore_ref text,
  p_expected_tombstone_count integer,
  p_manifest_sha256 text,
  p_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_tombstone_count < 0
    OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_sidecar_manifest';
  END IF;
  UPDATE private.account_restore_quarantines
  SET expected_tombstone_count = p_expected_tombstone_count,
      sidecar_manifest_sha256 = p_manifest_sha256,
      sidecar_manifest_evidence_ref = p_evidence_ref,
      sidecar_manifest_verified = true
  WHERE restore_ref = p_restore_ref AND state = 'quarantined'
    AND traffic_enabled = false AND provider_egress_blocked = true;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_quarantined'; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_account_restore_quarantine_v1(
  p_restore_ref text,
  p_snapshot_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_reference';
  END IF;
  INSERT INTO private.account_restore_quarantines(restore_ref,snapshot_ref)
  VALUES(p_restore_ref,p_snapshot_ref);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_tombstone_replay_v1(
  p_restore_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_disposition_applied boolean,
  p_evidence_ref text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch < 1
    OR (p_disposition_applied AND p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_replay';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines q
    WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
      AND q.traffic_enabled = false AND q.provider_egress_blocked = true
      AND q.sidecar_manifest_verified = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_sidecar_must_be_verified_before_replay';
  END IF;
  INSERT INTO private.account_restore_tombstone_replays(
    restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,evidence_ref
  ) VALUES (
    p_restore_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,p_disposition_applied,p_evidence_ref
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v1(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text,
  p_auth_verified boolean,
  p_rls_verified boolean,
  p_foreign_keys_verified boolean,
  p_billing_links_verified boolean,
  p_export_disabled_verified boolean,
  p_provider_egress_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_expected integer; v_actual integer; v_unapplied integer;
BEGIN
  IF p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;
  SELECT q.expected_tombstone_count INTO v_expected
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
    AND q.traffic_enabled = false AND q.provider_egress_blocked = true
    AND q.sidecar_manifest_verified = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing'; END IF;
  SELECT count(*), count(*) FILTER (WHERE r.disposition_applied = false)
    INTO v_actual, v_unapplied
  FROM private.account_restore_tombstone_replays r WHERE r.restore_ref = p_restore_ref;
  IF v_actual <> v_expected OR v_unapplied <> 0
    OR NOT (p_auth_verified AND p_rls_verified AND p_foreign_keys_verified
      AND p_billing_links_verified AND p_export_disabled_verified AND p_provider_egress_verified) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_validation_incomplete';
  END IF;
  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_receipt_ref text,
  p_actor_ref text,
  p_evidence_ref text
)
RETURNS TABLE(overall_status text, all_data_erased_claim_allowed boolean, receipt_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_category_count integer;
  v_unresolved integer;
  v_retained integer;
  v_assurance_count integer;
  v_assurance_bad integer;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_snapshot_count integer;
  v_unverified_expiry integer;
  v_required_retention timestamptz;
  v_sidecar private.account_closure_tombstone_sidecars%rowtype;
  v_pending_outbox integer;
  v_body jsonb;
  v_hash text;
  v_complete boolean;
BEGIN
  IF p_receipt_ref !~ '^rcpt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_receipt_reference';
  END IF;
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'backup_expiry_pending'
    OR v_closure.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_finalization_state_or_version_conflict';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.status IN ('pending','unverified','failed')),
         count(*) FILTER (WHERE d.status = 'retained')
  INTO v_category_count, v_unresolved, v_retained
  FROM private.account_closure_dispositions d WHERE d.closure_id = p_closure_id;
  IF v_category_count <> 22 OR v_unresolved <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_category_dispositions_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a.verified = false OR a.evidence_ref IS NULL)
  INTO v_assurance_count, v_assurance_bad
  FROM private.account_closure_assurance_evidence a WHERE a.closure_id = p_closure_id;
  IF v_assurance_count <> 5 OR v_assurance_bad <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_cross_system_assurance_incomplete';
  END IF;
  SELECT * INTO v_inventory FROM private.account_closure_backup_inventories
  WHERE closure_id = p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL
    OR (v_inventory.no_preclosure_backups_attested AND EXISTS (
      SELECT 1 FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_backup_inventory_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE s.expiry_verified = false OR s.expires_at IS NULL OR s.evidence_ref IS NULL),
         max(s.expires_at)
  INTO v_snapshot_count, v_unverified_expiry, v_required_retention
  FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id;
  IF v_snapshot_count = 0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'empty_backup_inventory_not_attested';
  END IF;
  IF v_unverified_expiry <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'backup_expiry_unverified';
  END IF;
  v_required_retention := greatest(coalesce(v_required_retention, v_closure.requested_at), v_closure.requested_at)
    + interval '30 days';
  SELECT * INTO v_sidecar FROM private.account_closure_tombstone_sidecars s
  WHERE s.closure_id = p_closure_id
    AND s.immutable_storage_verified = true AND s.readback_verified = true
    AND s.verified_at IS NOT NULL AND s.retention_until >= v_required_retention
  ORDER BY s.verified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'independent_encrypted_tombstone_sidecar_not_verified';
  END IF;
  IF clock_timestamp() < v_required_retention AND NOT EXISTS (
    SELECT 1 FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id
      AND d.category_key = 'storage_and_backups'
      AND d.status = 'retained'
      AND d.retention_until >= v_required_retention
      AND d.retention_basis_code = 'provider_backup_expiry'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'preclosure_backup_retention_must_be_disclosed';
  END IF;
  SELECT count(*) INTO v_pending_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.state NOT IN ('processed','cancelled');
  IF v_pending_outbox <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_outbox_work_unresolved';
  END IF;

  v_complete := v_retained = 0 AND clock_timestamp() >= v_required_retention;
  overall_status := CASE WHEN v_complete THEN 'completed' ELSE 'completed_with_retention' END;
  all_data_erased_claim_allowed := v_complete;
  SELECT jsonb_build_object(
    'schemaVersion','1.1.0',
    'closureRef',v_closure.closure_id,
    'policyVersion',v_closure.policy_version,
    'overallStatus',overall_status,
    'allDataErasedClaimAllowed',all_data_erased_claim_allowed,
    'categoryDispositions',(
      SELECT jsonb_agg(jsonb_build_object(
        'category',d.category_key,'status',d.status,'evidenceRef',d.evidence_ref,
        'retentionBasisCode',d.retention_basis_code,'retentionUntil',d.retention_until
      ) ORDER BY d.category_key)
      FROM private.account_closure_dispositions d WHERE d.closure_id=p_closure_id
    ),
    'backupRetentionUntil',v_required_retention,
    'tombstoneRef',v_sidecar.tombstone_ref,
    'tombstoneStorage',v_sidecar.external_store_code,
    'tombstoneEvidenceRef',v_sidecar.evidence_ref,
    'assuranceEvidence',(
      SELECT jsonb_agg(jsonb_build_object(
        'assurance',a.assurance_key,'evidenceRef',a.evidence_ref
      ) ORDER BY a.assurance_key)
      FROM private.account_closure_assurance_evidence a WHERE a.closure_id=p_closure_id
    ),
    'issuedAt',clock_timestamp()
  ) INTO v_body;
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_completion_receipts(
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    p_receipt_ref,p_closure_id,overall_status,all_data_erased_claim_allowed,
    v_closure.policy_version,22,v_body,v_hash,clock_timestamp()+interval '365 days'+interval '1 second'
  );
  INSERT INTO private.account_closure_events(
    event_id,closure_id,sequence,from_state,to_state,actor_ref,evidence_ref,receipt_ref,details_digest
  ) VALUES (
    'evt_'||replace(gen_random_uuid()::text,'-',''),
    p_closure_id,v_closure.version+1,v_closure.state,'closed_with_receipt',
    p_actor_ref,p_evidence_ref,p_receipt_ref,v_hash
  );
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,
      updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE closure_id=p_closure_id;
  receipt_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_closed_account_subject_ref_v1(
  p_closure_id text,
  p_expected_version bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'closed_with_receipt' OR v_row.version <> p_expected_version
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_closure_receipt_required_before_identity_detachment';
  END IF;
  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_row.subject_ref AND binding_state='active' AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'active_account_subject_binding_not_found';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_account_closure_request_v1(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_account_restore_quarantine_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.create_account_closure_request_v1(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_account_restore_quarantine_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) TO service_role;

COMMIT;
),
  PRIMARY KEY(closure_id, assurance_key)
);

CREATE TABLE IF NOT EXISTS private.account_closure_tombstone_sidecars (
  tombstone_ref text PRIMARY KEY CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  external_store_code text NOT NULL CHECK (external_store_code IN (
    'dropbox','cloudflare_r2','aws_s3_object_lock','other_external'
  )),
  external_account_ref text NOT NULL CHECK (external_account_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  external_object_ref text NOT NULL CHECK (external_object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{2,511}$'),
  encryption_algorithm text NOT NULL CHECK (encryption_algorithm = 'AES-256-GCM'),
  encryption_key_ref text NOT NULL CHECK (encryption_key_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  immutable_storage_verified boolean NOT NULL DEFAULT false,
  readback_verified boolean NOT NULL DEFAULT false,
  retention_until timestamptz NOT NULL,
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (retention_until > created_at),
  CHECK (
    (immutable_storage_verified = true AND readback_verified = true AND verified_at IS NOT NULL)
    OR (verified_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_tombstone_sidecars_closure_idx
  ON private.account_closure_tombstone_sidecars(closure_id, retention_until DESC);

CREATE TABLE IF NOT EXISTS private.account_closure_completion_receipts (
  receipt_ref text PRIMARY KEY CHECK (receipt_ref ~ '^rcpt_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL UNIQUE REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  overall_status text NOT NULL CHECK (overall_status IN ('completed','completed_with_retention')),
  all_data_erased_claim_allowed boolean NOT NULL,
  policy_version text NOT NULL CHECK (policy_version = '1.1.0'),
  category_count integer NOT NULL CHECK (category_count = 22),
  receipt_body jsonb NOT NULL CHECK (jsonb_typeof(receipt_body) = 'object'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at >= created_at + interval '365 days'),
  CHECK (
    (overall_status = 'completed' AND all_data_erased_claim_allowed = true)
    OR (overall_status = 'completed_with_retention' AND all_data_erased_claim_allowed = false)
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_quarantines (
  restore_ref text PRIMARY KEY CHECK (restore_ref ~ '^rst_[A-Za-z0-9_-]{12,96}$'),
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','released','blocked')),
  traffic_enabled boolean NOT NULL DEFAULT false,
  provider_egress_blocked boolean NOT NULL DEFAULT true,
  expected_tombstone_count integer,
  sidecar_manifest_sha256 text CHECK (sidecar_manifest_sha256 IS NULL OR sidecar_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  sidecar_manifest_evidence_ref text CHECK (sidecar_manifest_evidence_ref IS NULL OR sidecar_manifest_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  sidecar_manifest_verified boolean NOT NULL DEFAULT false,
  quarantine_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz,
  release_actor_ref text CHECK (release_actor_ref IS NULL OR release_actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  release_evidence_ref text CHECK (release_evidence_ref IS NULL OR release_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  CHECK (state <> 'released' OR (traffic_enabled = true AND provider_egress_blocked = false AND released_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_tombstone_replays (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  disposition_applied boolean NOT NULL DEFAULT false,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  replayed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref, tombstone_ref),
  CHECK (disposition_applied = false OR evidence_ref IS NOT NULL)
);

ALTER TABLE private.account_closure_category_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_subject_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_disposition_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_assurance_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_tombstone_sidecars ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_completion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_quarantines ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_tombstone_replays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_closure_category_catalog,
  private.account_subject_refs, private.account_closure_operations,
  private.account_closure_events, private.account_closure_dispositions,
  private.account_closure_disposition_events, private.account_closure_outbox,
  private.account_closure_backup_inventories, private.account_closure_backup_snapshots,
  private.account_closure_assurance_evidence, private.account_closure_tombstone_sidecars,
  private.account_closure_completion_receipts, private.account_restore_quarantines,
  private.account_restore_tombstone_replays
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON private.account_closure_category_catalog TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_subject_refs TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_operations TO service_role;
GRANT SELECT, INSERT ON private.account_closure_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_dispositions TO service_role;
GRANT SELECT, INSERT ON private.account_closure_disposition_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_backup_inventories TO service_role;
GRANT SELECT, INSERT ON private.account_closure_backup_snapshots TO service_role;
GRANT SELECT, INSERT ON private.account_closure_assurance_evidence TO service_role;
GRANT SELECT, INSERT ON private.account_closure_tombstone_sidecars TO service_role;
GRANT SELECT, INSERT ON private.account_closure_completion_receipts TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_restore_quarantines TO service_role;
GRANT SELECT, INSERT ON private.account_restore_tombstone_replays TO service_role;

REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
  private.account_closure_events, private.account_closure_disposition_events,
  private.account_closure_backup_snapshots, private.account_closure_tombstone_sidecars,
  private.account_closure_assurance_evidence, private.account_closure_completion_receipts,
  private.account_restore_tombstone_replays
FROM service_role;

CREATE OR REPLACE FUNCTION public.create_account_closure_request_v1(
  p_auth_user_id uuid,
  p_idempotency_key_hash text
)
RETURNS TABLE(closure_id text, subject_ref text, lifecycle_state text, lifecycle_version bigint, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_subject text;
  v_closure text;
  v_event text;
  v_actor text;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_request';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_auth_user_id::text, 0));
  INSERT INTO private.account_subject_refs(auth_user_id)
  VALUES (p_auth_user_id)
  ON CONFLICT (auth_user_id) WHERE auth_user_id IS NOT NULL DO NOTHING;
  SELECT s.subject_ref INTO v_subject
  FROM private.account_subject_refs s
  WHERE s.auth_user_id = p_auth_user_id AND s.binding_state = 'active'
  FOR UPDATE;
  IF v_subject IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'account_subject_binding_unavailable';
  END IF;
  SELECT o.closure_id, o.state, o.version
  INTO closure_id, lifecycle_state, lifecycle_version
  FROM private.account_closure_operations o
  WHERE o.subject_ref = v_subject AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN
    subject_ref := v_subject;
    duplicate := true;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.account_closure_operations o
    WHERE o.subject_ref = v_subject
      AND o.state NOT IN ('closed_with_receipt','failed','cancelled')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'another_closure_request_is_open';
  END IF;

  v_closure := 'clo_' || replace(gen_random_uuid()::text, '-', '');
  v_event := 'evt_' || replace(gen_random_uuid()::text, '-', '');
  v_actor := 'actor_system_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO private.account_closure_operations(
    closure_id, subject_ref, idempotency_key_hash, policy_version, state, version
  ) VALUES (v_closure, v_subject, p_idempotency_key_hash, '1.1.0', 'requested', 1);
  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref
  ) VALUES (v_event, v_closure, 1, NULL, 'requested', v_actor);
  INSERT INTO private.account_closure_dispositions(closure_id, category_key)
  SELECT v_closure, c.category_key
  FROM private.account_closure_category_catalog c
  WHERE c.required = true
  ORDER BY c.category_key;

  closure_id := v_closure;
  subject_ref := v_subject;
  lifecycle_state := 'requested';
  lifecycle_version := 1;
  duplicate := false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_event_id text,
  p_to_state text,
  p_actor_ref text,
  p_evidence_ref text,
  p_blocker_code text DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_resolution_ref text DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_state text, current_version bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_next text;
  v_resume text;
  v_blocker text;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_transition';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_events e WHERE e.event_id = p_event_id AND e.closure_id = p_closure_id) THEN
    applied := false; duplicate := true; current_state := v_row.state; current_version := v_row.version;
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_version_conflict';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_state_is_terminal';
  END IF;

  v_resume := NULL;
  v_blocker := NULL;
  IF p_to_state = 'blocked' THEN
    IF v_row.state IN ('blocked','closed_with_receipt','failed','cancelled') OR p_blocker_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_blocked_transition';
    END IF;
    v_resume := v_row.state;
    v_blocker := p_blocker_code;
  ELSIF v_row.state = 'blocked' THEN
    IF p_to_state = 'failed' OR p_to_state = 'cancelled' THEN
      IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
      END IF;
    ELSIF p_to_state IS DISTINCT FROM v_row.resume_state
      OR p_resolution_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'blocked_closure_resolution_required';
    END IF;
  ELSIF p_to_state IN ('failed','cancelled') THEN
    IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
    END IF;
  ELSE
    v_next := CASE v_row.state
      WHEN 'requested' THEN 'verified'
      WHEN 'verified' THEN 'activity_frozen'
      WHEN 'activity_frozen' THEN 'export_prepared'
      WHEN 'export_prepared' THEN 'billing_resolved'
      WHEN 'billing_resolved' THEN 'primary_data_disposition'
      WHEN 'primary_data_disposition' THEN 'processor_disposition_pending'
      WHEN 'processor_disposition_pending' THEN 'backup_expiry_pending'
      ELSE NULL
    END;
    IF p_to_state IS DISTINCT FROM v_next OR p_to_state = 'closed_with_receipt' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'non_monotonic_or_skipped_closure_transition';
    END IF;
  END IF;

  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref, evidence_ref,
    blocker_code, reason_code, resolution_ref
  ) VALUES (
    p_event_id, p_closure_id, v_row.version + 1, v_row.state, p_to_state, p_actor_ref,
    p_evidence_ref, v_blocker, p_reason_code, p_resolution_ref
  );
  UPDATE private.account_closure_operations
  SET state = p_to_state,
      version = version + 1,
      last_event_id = p_event_id,
      resume_state = v_resume,
      blocker_code = v_blocker,
      updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id;
  applied := true; duplicate := false; current_state := p_to_state; current_version := v_row.version + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_account_closure_disposition_v1(
  p_closure_id text,
  p_category_key text,
  p_expected_revision bigint,
  p_event_id text,
  p_status text,
  p_actor_ref text,
  p_evidence_ref text DEFAULT NULL,
  p_retention_basis_code text DEFAULT NULL,
  p_retention_until timestamptz DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_revision bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_dispositions%rowtype;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_status NOT IN ('completed','pending','retained','not_applicable','unverified','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_disposition';
  END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_disposition_events e WHERE e.event_id = p_event_id) THEN
    SELECT d.revision INTO current_revision FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key;
    applied := false; duplicate := true; RETURN NEXT; RETURN;
  END IF;
  SELECT * INTO v_row FROM private.account_closure_dispositions d
  WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_category_not_found'; END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_disposition_revision_conflict';
  END IF;
  IF p_status IN ('completed','not_applicable') AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' OR p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'completed_disposition_requires_evidence_only';
  END IF;
  IF p_status = 'retained' AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR p_retention_basis_code NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
      OR p_retention_until IS NULL OR p_retention_until <= clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'retained_disposition_requires_approved_basis_and_expiry';
  END IF;
  IF p_status IN ('pending','unverified','failed') AND
    (p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unresolved_disposition_cannot_set_retention';
  END IF;
  UPDATE private.account_closure_dispositions
  SET status = p_status, evidence_ref = p_evidence_ref,
      retention_basis_code = p_retention_basis_code, retention_until = p_retention_until,
      revision = revision + 1, updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id AND category_key = p_category_key;
  INSERT INTO private.account_closure_disposition_events(
    event_id, closure_id, category_key, prior_status, next_status,
    prior_revision, next_revision, evidence_ref, actor_ref
  ) VALUES (
    p_event_id, p_closure_id, p_category_key, v_row.status, p_status,
    v_row.revision, v_row.revision + 1, p_evidence_ref, p_actor_ref
  );
  applied := true; duplicate := false; current_revision := v_row.revision + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype; v_id text;
BEGIN
  IF p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_destination NOT IN ('paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory','tombstone_publish','completion_receipt')
    OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_outbox_task';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations WHERE closure_id = p_closure_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  SELECT o.outbox_id INTO v_id FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.destination = p_destination
    AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN outbox_id := v_id; duplicate := true; RETURN NEXT; RETURN; END IF;
  INSERT INTO private.account_closure_outbox(
    closure_id, subject_ref, category_key, destination,
    idempotency_key_hash, payload_ref, max_attempts
  ) VALUES (
    p_closure_id, v_row.subject_ref, p_category_key, p_destination,
    p_idempotency_key_hash, p_payload_ref, p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;
  duplicate := false; RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_account_closure_outbox_v1(
  p_worker_ref text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF private.account_closure_outbox
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  IF p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_lease_seconds NOT BETWEEN 5 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_lease';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_outbox o
  WHERE o.state IN ('pending','retryable_failure')
    AND o.next_attempt_at <= clock_timestamp()
    AND o.attempts < o.max_attempts
  ORDER BY o.next_attempt_at, o.created_at
  LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE private.account_closure_outbox
  SET state = 'leased', attempts = attempts + 1, version = version + 1,
      lease_owner = p_worker_ref,
      lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
      updated_at = clock_timestamp()
  WHERE private.account_closure_outbox.outbox_id = v_row.outbox_id
  RETURNING * INTO v_row;
  RETURN NEXT v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_account_closure_outbox_v1(
  p_outbox_id text,
  p_expected_version bigint,
  p_worker_ref text,
  p_outcome text,
  p_error_code text DEFAULT NULL,
  p_next_attempt_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_outbox
  WHERE outbox_id = p_outbox_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'leased' OR v_row.version <> p_expected_version
    OR v_row.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_row.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'outbox_lease_not_owned_or_expired';
  END IF;
  IF p_outcome NOT IN ('processed','retryable_failure','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_outcome';
  END IF;
  IF p_outcome <> 'processed' AND p_error_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'normalized_outbox_error_code_required';
  END IF;
  IF p_outcome = 'retryable_failure' AND
    (p_next_attempt_at IS NULL OR v_row.attempts >= v_row.max_attempts) THEN
    p_outcome := 'failed';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = p_outcome,
      next_attempt_at = COALESCE(p_next_attempt_at, next_attempt_at),
      last_error_code = CASE WHEN p_outcome = 'processed' THEN NULL ELSE p_error_code END,
      lease_owner = NULL, lease_expires_at = NULL,
      version = version + 1, updated_at = clock_timestamp()
  WHERE outbox_id = p_outbox_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attest_account_restore_sidecar_manifest_v1(
  p_restore_ref text,
  p_expected_tombstone_count integer,
  p_manifest_sha256 text,
  p_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_tombstone_count < 0
    OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_sidecar_manifest';
  END IF;
  UPDATE private.account_restore_quarantines
  SET expected_tombstone_count = p_expected_tombstone_count,
      sidecar_manifest_sha256 = p_manifest_sha256,
      sidecar_manifest_evidence_ref = p_evidence_ref,
      sidecar_manifest_verified = true
  WHERE restore_ref = p_restore_ref AND state = 'quarantined'
    AND traffic_enabled = false AND provider_egress_blocked = true;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_quarantined'; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_account_restore_quarantine_v1(
  p_restore_ref text,
  p_snapshot_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_reference';
  END IF;
  INSERT INTO private.account_restore_quarantines(restore_ref,snapshot_ref)
  VALUES(p_restore_ref,p_snapshot_ref);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_tombstone_replay_v1(
  p_restore_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_disposition_applied boolean,
  p_evidence_ref text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch < 1
    OR (p_disposition_applied AND p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_replay';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines q
    WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
      AND q.traffic_enabled = false AND q.provider_egress_blocked = true
      AND q.sidecar_manifest_verified = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_sidecar_must_be_verified_before_replay';
  END IF;
  INSERT INTO private.account_restore_tombstone_replays(
    restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,evidence_ref
  ) VALUES (
    p_restore_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,p_disposition_applied,p_evidence_ref
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v1(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text,
  p_auth_verified boolean,
  p_rls_verified boolean,
  p_foreign_keys_verified boolean,
  p_billing_links_verified boolean,
  p_export_disabled_verified boolean,
  p_provider_egress_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_expected integer; v_actual integer; v_unapplied integer;
BEGIN
  IF p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;
  SELECT q.expected_tombstone_count INTO v_expected
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
    AND q.traffic_enabled = false AND q.provider_egress_blocked = true
    AND q.sidecar_manifest_verified = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing'; END IF;
  SELECT count(*), count(*) FILTER (WHERE r.disposition_applied = false)
    INTO v_actual, v_unapplied
  FROM private.account_restore_tombstone_replays r WHERE r.restore_ref = p_restore_ref;
  IF v_actual <> v_expected OR v_unapplied <> 0
    OR NOT (p_auth_verified AND p_rls_verified AND p_foreign_keys_verified
      AND p_billing_links_verified AND p_export_disabled_verified AND p_provider_egress_verified) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_validation_incomplete';
  END IF;
  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_receipt_ref text,
  p_actor_ref text,
  p_evidence_ref text
)
RETURNS TABLE(overall_status text, all_data_erased_claim_allowed boolean, receipt_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_category_count integer;
  v_unresolved integer;
  v_retained integer;
  v_assurance_count integer;
  v_assurance_bad integer;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_snapshot_count integer;
  v_unverified_expiry integer;
  v_required_retention timestamptz;
  v_sidecar private.account_closure_tombstone_sidecars%rowtype;
  v_pending_outbox integer;
  v_body jsonb;
  v_hash text;
  v_complete boolean;
BEGIN
  IF p_receipt_ref !~ '^rcpt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_receipt_reference';
  END IF;
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'backup_expiry_pending'
    OR v_closure.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_finalization_state_or_version_conflict';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.status IN ('pending','unverified','failed')),
         count(*) FILTER (WHERE d.status = 'retained')
  INTO v_category_count, v_unresolved, v_retained
  FROM private.account_closure_dispositions d WHERE d.closure_id = p_closure_id;
  IF v_category_count <> 22 OR v_unresolved <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_category_dispositions_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a.verified = false OR a.evidence_ref IS NULL)
  INTO v_assurance_count, v_assurance_bad
  FROM private.account_closure_assurance_evidence a WHERE a.closure_id = p_closure_id;
  IF v_assurance_count <> 5 OR v_assurance_bad <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_cross_system_assurance_incomplete';
  END IF;
  SELECT * INTO v_inventory FROM private.account_closure_backup_inventories
  WHERE closure_id = p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL
    OR (v_inventory.no_preclosure_backups_attested AND EXISTS (
      SELECT 1 FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_backup_inventory_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE s.expiry_verified = false OR s.expires_at IS NULL OR s.evidence_ref IS NULL),
         max(s.expires_at)
  INTO v_snapshot_count, v_unverified_expiry, v_required_retention
  FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id;
  IF v_snapshot_count = 0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'empty_backup_inventory_not_attested';
  END IF;
  IF v_unverified_expiry <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'backup_expiry_unverified';
  END IF;
  v_required_retention := greatest(coalesce(v_required_retention, v_closure.requested_at), v_closure.requested_at)
    + interval '30 days';
  SELECT * INTO v_sidecar FROM private.account_closure_tombstone_sidecars s
  WHERE s.closure_id = p_closure_id
    AND s.immutable_storage_verified = true AND s.readback_verified = true
    AND s.verified_at IS NOT NULL AND s.retention_until >= v_required_retention
  ORDER BY s.verified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'independent_encrypted_tombstone_sidecar_not_verified';
  END IF;
  IF clock_timestamp() < v_required_retention AND NOT EXISTS (
    SELECT 1 FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id
      AND d.category_key = 'storage_and_backups'
      AND d.status = 'retained'
      AND d.retention_until >= v_required_retention
      AND d.retention_basis_code = 'provider_backup_expiry'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'preclosure_backup_retention_must_be_disclosed';
  END IF;
  SELECT count(*) INTO v_pending_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.state NOT IN ('processed','cancelled');
  IF v_pending_outbox <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_outbox_work_unresolved';
  END IF;

  v_complete := v_retained = 0 AND clock_timestamp() >= v_required_retention;
  overall_status := CASE WHEN v_complete THEN 'completed' ELSE 'completed_with_retention' END;
  all_data_erased_claim_allowed := v_complete;
  SELECT jsonb_build_object(
    'schemaVersion','1.1.0',
    'closureRef',v_closure.closure_id,
    'policyVersion',v_closure.policy_version,
    'overallStatus',overall_status,
    'allDataErasedClaimAllowed',all_data_erased_claim_allowed,
    'categoryDispositions',(
      SELECT jsonb_agg(jsonb_build_object(
        'category',d.category_key,'status',d.status,'evidenceRef',d.evidence_ref,
        'retentionBasisCode',d.retention_basis_code,'retentionUntil',d.retention_until
      ) ORDER BY d.category_key)
      FROM private.account_closure_dispositions d WHERE d.closure_id=p_closure_id
    ),
    'backupRetentionUntil',v_required_retention,
    'tombstoneRef',v_sidecar.tombstone_ref,
    'tombstoneStorage',v_sidecar.external_store_code,
    'tombstoneEvidenceRef',v_sidecar.evidence_ref,
    'assuranceEvidence',(
      SELECT jsonb_agg(jsonb_build_object(
        'assurance',a.assurance_key,'evidenceRef',a.evidence_ref
      ) ORDER BY a.assurance_key)
      FROM private.account_closure_assurance_evidence a WHERE a.closure_id=p_closure_id
    ),
    'issuedAt',clock_timestamp()
  ) INTO v_body;
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_completion_receipts(
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    p_receipt_ref,p_closure_id,overall_status,all_data_erased_claim_allowed,
    v_closure.policy_version,22,v_body,v_hash,clock_timestamp()+interval '365 days'+interval '1 second'
  );
  INSERT INTO private.account_closure_events(
    event_id,closure_id,sequence,from_state,to_state,actor_ref,evidence_ref,receipt_ref,details_digest
  ) VALUES (
    'evt_'||replace(gen_random_uuid()::text,'-',''),
    p_closure_id,v_closure.version+1,v_closure.state,'closed_with_receipt',
    p_actor_ref,p_evidence_ref,p_receipt_ref,v_hash
  );
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,
      updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE closure_id=p_closure_id;
  receipt_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_closed_account_subject_ref_v1(
  p_closure_id text,
  p_expected_version bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'closed_with_receipt' OR v_row.version <> p_expected_version
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_closure_receipt_required_before_identity_detachment';
  END IF;
  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_row.subject_ref AND binding_state='active' AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'active_account_subject_binding_not_found';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_account_closure_request_v1(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_account_restore_quarantine_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.create_account_closure_request_v1(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_account_restore_quarantine_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) TO service_role;

COMMIT;
) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'normalized_outbox_error_code_required';
  END IF;
  IF p_outcome = 'retryable_failure' AND
    (p_next_attempt_at IS NULL OR v_row.attempts >= v_row.max_attempts) THEN
    p_outcome := 'failed';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = p_outcome,
      next_attempt_at = COALESCE(p_next_attempt_at, next_attempt_at),
      last_error_code = CASE WHEN p_outcome = 'processed' THEN NULL ELSE p_error_code END,
      lease_owner = NULL, lease_expires_at = NULL,
      version = version + 1, updated_at = clock_timestamp()
  WHERE outbox_id = p_outbox_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attest_account_restore_sidecar_manifest_v1(
  p_restore_ref text,
  p_expected_tombstone_count integer,
  p_manifest_sha256 text,
  p_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_tombstone_count < 0
    OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_sidecar_manifest';
  END IF;
  UPDATE private.account_restore_quarantines
  SET expected_tombstone_count = p_expected_tombstone_count,
      sidecar_manifest_sha256 = p_manifest_sha256,
      sidecar_manifest_evidence_ref = p_evidence_ref,
      sidecar_manifest_verified = true
  WHERE restore_ref = p_restore_ref AND state = 'quarantined'
    AND traffic_enabled = false AND provider_egress_blocked = true;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_quarantined'; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_account_restore_quarantine_v1(
  p_restore_ref text,
  p_snapshot_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_reference';
  END IF;
  INSERT INTO private.account_restore_quarantines(restore_ref,snapshot_ref)
  VALUES(p_restore_ref,p_snapshot_ref);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_tombstone_replay_v1(
  p_restore_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_disposition_applied boolean,
  p_evidence_ref text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch < 1
    OR (p_disposition_applied AND p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_replay';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines q
    WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
      AND q.traffic_enabled = false AND q.provider_egress_blocked = true
      AND q.sidecar_manifest_verified = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_sidecar_must_be_verified_before_replay';
  END IF;
  INSERT INTO private.account_restore_tombstone_replays(
    restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,evidence_ref
  ) VALUES (
    p_restore_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,p_disposition_applied,p_evidence_ref
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v1(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text,
  p_auth_verified boolean,
  p_rls_verified boolean,
  p_foreign_keys_verified boolean,
  p_billing_links_verified boolean,
  p_export_disabled_verified boolean,
  p_provider_egress_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_expected integer; v_actual integer; v_unapplied integer;
BEGIN
  IF p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;
  SELECT q.expected_tombstone_count INTO v_expected
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
    AND q.traffic_enabled = false AND q.provider_egress_blocked = true
    AND q.sidecar_manifest_verified = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing'; END IF;
  SELECT count(*), count(*) FILTER (WHERE r.disposition_applied = false)
    INTO v_actual, v_unapplied
  FROM private.account_restore_tombstone_replays r WHERE r.restore_ref = p_restore_ref;
  IF v_actual <> v_expected OR v_unapplied <> 0
    OR NOT (p_auth_verified AND p_rls_verified AND p_foreign_keys_verified
      AND p_billing_links_verified AND p_export_disabled_verified AND p_provider_egress_verified) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_validation_incomplete';
  END IF;
  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_receipt_ref text,
  p_actor_ref text,
  p_evidence_ref text
)
RETURNS TABLE(overall_status text, all_data_erased_claim_allowed boolean, receipt_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_category_count integer;
  v_unresolved integer;
  v_retained integer;
  v_assurance_count integer;
  v_assurance_bad integer;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_snapshot_count integer;
  v_unverified_expiry integer;
  v_required_retention timestamptz;
  v_sidecar private.account_closure_tombstone_sidecars%rowtype;
  v_pending_outbox integer;
  v_body jsonb;
  v_hash text;
  v_complete boolean;
BEGIN
  IF p_receipt_ref !~ '^rcpt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_receipt_reference';
  END IF;
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'backup_expiry_pending'
    OR v_closure.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_finalization_state_or_version_conflict';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.status IN ('pending','unverified','failed')),
         count(*) FILTER (WHERE d.status = 'retained')
  INTO v_category_count, v_unresolved, v_retained
  FROM private.account_closure_dispositions d WHERE d.closure_id = p_closure_id;
  IF v_category_count <> 22 OR v_unresolved <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_category_dispositions_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a.verified = false OR a.evidence_ref IS NULL)
  INTO v_assurance_count, v_assurance_bad
  FROM private.account_closure_assurance_evidence a WHERE a.closure_id = p_closure_id;
  IF v_assurance_count <> 5 OR v_assurance_bad <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_cross_system_assurance_incomplete';
  END IF;
  SELECT * INTO v_inventory FROM private.account_closure_backup_inventories
  WHERE closure_id = p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL
    OR (v_inventory.no_preclosure_backups_attested AND EXISTS (
      SELECT 1 FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_backup_inventory_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE s.expiry_verified = false OR s.expires_at IS NULL OR s.evidence_ref IS NULL),
         max(s.expires_at)
  INTO v_snapshot_count, v_unverified_expiry, v_required_retention
  FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id;
  IF v_snapshot_count = 0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'empty_backup_inventory_not_attested';
  END IF;
  IF v_unverified_expiry <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'backup_expiry_unverified';
  END IF;
  v_required_retention := greatest(coalesce(v_required_retention, v_closure.requested_at), v_closure.requested_at)
    + interval '30 days';
  SELECT * INTO v_sidecar FROM private.account_closure_tombstone_sidecars s
  WHERE s.closure_id = p_closure_id
    AND s.immutable_storage_verified = true AND s.readback_verified = true
    AND s.verified_at IS NOT NULL AND s.retention_until >= v_required_retention
  ORDER BY s.verified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'independent_encrypted_tombstone_sidecar_not_verified';
  END IF;
  IF clock_timestamp() < v_required_retention AND NOT EXISTS (
    SELECT 1 FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id
      AND d.category_key = 'storage_and_backups'
      AND d.status = 'retained'
      AND d.retention_until >= v_required_retention
      AND d.retention_basis_code = 'provider_backup_expiry'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'preclosure_backup_retention_must_be_disclosed';
  END IF;
  SELECT count(*) INTO v_pending_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.state NOT IN ('processed','cancelled');
  IF v_pending_outbox <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_outbox_work_unresolved';
  END IF;

  v_complete := v_retained = 0 AND clock_timestamp() >= v_required_retention;
  overall_status := CASE WHEN v_complete THEN 'completed' ELSE 'completed_with_retention' END;
  all_data_erased_claim_allowed := v_complete;
  SELECT jsonb_build_object(
    'schemaVersion','1.1.0',
    'closureRef',v_closure.closure_id,
    'policyVersion',v_closure.policy_version,
    'overallStatus',overall_status,
    'allDataErasedClaimAllowed',all_data_erased_claim_allowed,
    'categoryDispositions',(
      SELECT jsonb_agg(jsonb_build_object(
        'category',d.category_key,'status',d.status,'evidenceRef',d.evidence_ref,
        'retentionBasisCode',d.retention_basis_code,'retentionUntil',d.retention_until
      ) ORDER BY d.category_key)
      FROM private.account_closure_dispositions d WHERE d.closure_id=p_closure_id
    ),
    'backupRetentionUntil',v_required_retention,
    'tombstoneRef',v_sidecar.tombstone_ref,
    'tombstoneStorage',v_sidecar.external_store_code,
    'tombstoneEvidenceRef',v_sidecar.evidence_ref,
    'assuranceEvidence',(
      SELECT jsonb_agg(jsonb_build_object(
        'assurance',a.assurance_key,'evidenceRef',a.evidence_ref
      ) ORDER BY a.assurance_key)
      FROM private.account_closure_assurance_evidence a WHERE a.closure_id=p_closure_id
    ),
    'issuedAt',clock_timestamp()
  ) INTO v_body;
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_completion_receipts(
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    p_receipt_ref,p_closure_id,overall_status,all_data_erased_claim_allowed,
    v_closure.policy_version,22,v_body,v_hash,clock_timestamp()+interval '365 days'+interval '1 second'
  );
  INSERT INTO private.account_closure_events(
    event_id,closure_id,sequence,from_state,to_state,actor_ref,evidence_ref,receipt_ref,details_digest
  ) VALUES (
    'evt_'||replace(gen_random_uuid()::text,'-',''),
    p_closure_id,v_closure.version+1,v_closure.state,'closed_with_receipt',
    p_actor_ref,p_evidence_ref,p_receipt_ref,v_hash
  );
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,
      updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE closure_id=p_closure_id;
  receipt_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_closed_account_subject_ref_v1(
  p_closure_id text,
  p_expected_version bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'closed_with_receipt' OR v_row.version <> p_expected_version
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_closure_receipt_required_before_identity_detachment';
  END IF;
  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_row.subject_ref AND binding_state='active' AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'active_account_subject_binding_not_found';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_account_closure_request_v1(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_account_restore_quarantine_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.create_account_closure_request_v1(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_account_restore_quarantine_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) TO service_role;

COMMIT;
),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_ref text NOT NULL CHECK (actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}
);

CREATE TABLE IF NOT EXISTS private.account_closure_tombstone_sidecars (
  tombstone_ref text PRIMARY KEY CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  external_store_code text NOT NULL CHECK (external_store_code IN (
    'dropbox','cloudflare_r2','aws_s3_object_lock','other_external'
  )),
  external_account_ref text NOT NULL CHECK (external_account_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  external_object_ref text NOT NULL CHECK (external_object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{2,511}$'),
  encryption_algorithm text NOT NULL CHECK (encryption_algorithm = 'AES-256-GCM'),
  encryption_key_ref text NOT NULL CHECK (encryption_key_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  immutable_storage_verified boolean NOT NULL DEFAULT false,
  readback_verified boolean NOT NULL DEFAULT false,
  retention_until timestamptz NOT NULL,
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (retention_until > created_at),
  CHECK (
    (immutable_storage_verified = true AND readback_verified = true AND verified_at IS NOT NULL)
    OR (verified_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_tombstone_sidecars_closure_idx
  ON private.account_closure_tombstone_sidecars(closure_id, retention_until DESC);

CREATE TABLE IF NOT EXISTS private.account_closure_completion_receipts (
  receipt_ref text PRIMARY KEY CHECK (receipt_ref ~ '^rcpt_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL UNIQUE REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  overall_status text NOT NULL CHECK (overall_status IN ('completed','completed_with_retention')),
  all_data_erased_claim_allowed boolean NOT NULL,
  policy_version text NOT NULL CHECK (policy_version = '1.1.0'),
  category_count integer NOT NULL CHECK (category_count = 22),
  receipt_body jsonb NOT NULL CHECK (jsonb_typeof(receipt_body) = 'object'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at >= created_at + interval '365 days'),
  CHECK (
    (overall_status = 'completed' AND all_data_erased_claim_allowed = true)
    OR (overall_status = 'completed_with_retention' AND all_data_erased_claim_allowed = false)
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_quarantines (
  restore_ref text PRIMARY KEY CHECK (restore_ref ~ '^rst_[A-Za-z0-9_-]{12,96}$'),
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','released','blocked')),
  traffic_enabled boolean NOT NULL DEFAULT false,
  provider_egress_blocked boolean NOT NULL DEFAULT true,
  expected_tombstone_count integer,
  sidecar_manifest_sha256 text CHECK (sidecar_manifest_sha256 IS NULL OR sidecar_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  sidecar_manifest_evidence_ref text CHECK (sidecar_manifest_evidence_ref IS NULL OR sidecar_manifest_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  sidecar_manifest_verified boolean NOT NULL DEFAULT false,
  quarantine_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz,
  release_actor_ref text CHECK (release_actor_ref IS NULL OR release_actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  release_evidence_ref text CHECK (release_evidence_ref IS NULL OR release_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  CHECK (state <> 'released' OR (traffic_enabled = true AND provider_egress_blocked = false AND released_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_tombstone_replays (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  disposition_applied boolean NOT NULL DEFAULT false,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  replayed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref, tombstone_ref),
  CHECK (disposition_applied = false OR evidence_ref IS NOT NULL)
);

ALTER TABLE private.account_closure_category_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_subject_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_disposition_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_assurance_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_tombstone_sidecars ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_completion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_quarantines ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_tombstone_replays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_closure_category_catalog,
  private.account_subject_refs, private.account_closure_operations,
  private.account_closure_events, private.account_closure_dispositions,
  private.account_closure_disposition_events, private.account_closure_outbox,
  private.account_closure_backup_inventories, private.account_closure_backup_snapshots,
  private.account_closure_assurance_evidence, private.account_closure_tombstone_sidecars,
  private.account_closure_completion_receipts, private.account_restore_quarantines,
  private.account_restore_tombstone_replays
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON private.account_closure_category_catalog TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_subject_refs TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_operations TO service_role;
GRANT SELECT, INSERT ON private.account_closure_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_dispositions TO service_role;
GRANT SELECT, INSERT ON private.account_closure_disposition_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_backup_inventories TO service_role;
GRANT SELECT, INSERT ON private.account_closure_backup_snapshots TO service_role;
GRANT SELECT, INSERT ON private.account_closure_assurance_evidence TO service_role;
GRANT SELECT, INSERT ON private.account_closure_tombstone_sidecars TO service_role;
GRANT SELECT, INSERT ON private.account_closure_completion_receipts TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_restore_quarantines TO service_role;
GRANT SELECT, INSERT ON private.account_restore_tombstone_replays TO service_role;

REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
  private.account_closure_events, private.account_closure_disposition_events,
  private.account_closure_backup_snapshots, private.account_closure_tombstone_sidecars,
  private.account_closure_assurance_evidence, private.account_closure_completion_receipts,
  private.account_restore_tombstone_replays
FROM service_role;

CREATE OR REPLACE FUNCTION public.create_account_closure_request_v1(
  p_auth_user_id uuid,
  p_idempotency_key_hash text
)
RETURNS TABLE(closure_id text, subject_ref text, lifecycle_state text, lifecycle_version bigint, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_subject text;
  v_closure text;
  v_event text;
  v_actor text;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_request';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_auth_user_id::text, 0));
  INSERT INTO private.account_subject_refs(auth_user_id)
  VALUES (p_auth_user_id)
  ON CONFLICT (auth_user_id) WHERE auth_user_id IS NOT NULL DO NOTHING;
  SELECT s.subject_ref INTO v_subject
  FROM private.account_subject_refs s
  WHERE s.auth_user_id = p_auth_user_id AND s.binding_state = 'active'
  FOR UPDATE;
  IF v_subject IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'account_subject_binding_unavailable';
  END IF;
  SELECT o.closure_id, o.state, o.version
  INTO closure_id, lifecycle_state, lifecycle_version
  FROM private.account_closure_operations o
  WHERE o.subject_ref = v_subject AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN
    subject_ref := v_subject;
    duplicate := true;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.account_closure_operations o
    WHERE o.subject_ref = v_subject
      AND o.state NOT IN ('closed_with_receipt','failed','cancelled')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'another_closure_request_is_open';
  END IF;

  v_closure := 'clo_' || replace(gen_random_uuid()::text, '-', '');
  v_event := 'evt_' || replace(gen_random_uuid()::text, '-', '');
  v_actor := 'actor_system_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO private.account_closure_operations(
    closure_id, subject_ref, idempotency_key_hash, policy_version, state, version
  ) VALUES (v_closure, v_subject, p_idempotency_key_hash, '1.1.0', 'requested', 1);
  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref
  ) VALUES (v_event, v_closure, 1, NULL, 'requested', v_actor);
  INSERT INTO private.account_closure_dispositions(closure_id, category_key)
  SELECT v_closure, c.category_key
  FROM private.account_closure_category_catalog c
  WHERE c.required = true
  ORDER BY c.category_key;

  closure_id := v_closure;
  subject_ref := v_subject;
  lifecycle_state := 'requested';
  lifecycle_version := 1;
  duplicate := false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_event_id text,
  p_to_state text,
  p_actor_ref text,
  p_evidence_ref text,
  p_blocker_code text DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_resolution_ref text DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_state text, current_version bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_next text;
  v_resume text;
  v_blocker text;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_transition';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_events e WHERE e.event_id = p_event_id AND e.closure_id = p_closure_id) THEN
    applied := false; duplicate := true; current_state := v_row.state; current_version := v_row.version;
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_version_conflict';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_state_is_terminal';
  END IF;

  v_resume := NULL;
  v_blocker := NULL;
  IF p_to_state = 'blocked' THEN
    IF v_row.state IN ('blocked','closed_with_receipt','failed','cancelled') OR p_blocker_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_blocked_transition';
    END IF;
    v_resume := v_row.state;
    v_blocker := p_blocker_code;
  ELSIF v_row.state = 'blocked' THEN
    IF p_to_state = 'failed' OR p_to_state = 'cancelled' THEN
      IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
      END IF;
    ELSIF p_to_state IS DISTINCT FROM v_row.resume_state
      OR p_resolution_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'blocked_closure_resolution_required';
    END IF;
  ELSIF p_to_state IN ('failed','cancelled') THEN
    IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
    END IF;
  ELSE
    v_next := CASE v_row.state
      WHEN 'requested' THEN 'verified'
      WHEN 'verified' THEN 'activity_frozen'
      WHEN 'activity_frozen' THEN 'export_prepared'
      WHEN 'export_prepared' THEN 'billing_resolved'
      WHEN 'billing_resolved' THEN 'primary_data_disposition'
      WHEN 'primary_data_disposition' THEN 'processor_disposition_pending'
      WHEN 'processor_disposition_pending' THEN 'backup_expiry_pending'
      ELSE NULL
    END;
    IF p_to_state IS DISTINCT FROM v_next OR p_to_state = 'closed_with_receipt' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'non_monotonic_or_skipped_closure_transition';
    END IF;
  END IF;

  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref, evidence_ref,
    blocker_code, reason_code, resolution_ref
  ) VALUES (
    p_event_id, p_closure_id, v_row.version + 1, v_row.state, p_to_state, p_actor_ref,
    p_evidence_ref, v_blocker, p_reason_code, p_resolution_ref
  );
  UPDATE private.account_closure_operations
  SET state = p_to_state,
      version = version + 1,
      last_event_id = p_event_id,
      resume_state = v_resume,
      blocker_code = v_blocker,
      updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id;
  applied := true; duplicate := false; current_state := p_to_state; current_version := v_row.version + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_account_closure_disposition_v1(
  p_closure_id text,
  p_category_key text,
  p_expected_revision bigint,
  p_event_id text,
  p_status text,
  p_actor_ref text,
  p_evidence_ref text DEFAULT NULL,
  p_retention_basis_code text DEFAULT NULL,
  p_retention_until timestamptz DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_revision bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_dispositions%rowtype;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_status NOT IN ('completed','pending','retained','not_applicable','unverified','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_disposition';
  END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_disposition_events e WHERE e.event_id = p_event_id) THEN
    SELECT d.revision INTO current_revision FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key;
    applied := false; duplicate := true; RETURN NEXT; RETURN;
  END IF;
  SELECT * INTO v_row FROM private.account_closure_dispositions d
  WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_category_not_found'; END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_disposition_revision_conflict';
  END IF;
  IF p_status IN ('completed','not_applicable') AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' OR p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'completed_disposition_requires_evidence_only';
  END IF;
  IF p_status = 'retained' AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR p_retention_basis_code NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
      OR p_retention_until IS NULL OR p_retention_until <= clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'retained_disposition_requires_approved_basis_and_expiry';
  END IF;
  IF p_status IN ('pending','unverified','failed') AND
    (p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unresolved_disposition_cannot_set_retention';
  END IF;
  UPDATE private.account_closure_dispositions
  SET status = p_status, evidence_ref = p_evidence_ref,
      retention_basis_code = p_retention_basis_code, retention_until = p_retention_until,
      revision = revision + 1, updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id AND category_key = p_category_key;
  INSERT INTO private.account_closure_disposition_events(
    event_id, closure_id, category_key, prior_status, next_status,
    prior_revision, next_revision, evidence_ref, actor_ref
  ) VALUES (
    p_event_id, p_closure_id, p_category_key, v_row.status, p_status,
    v_row.revision, v_row.revision + 1, p_evidence_ref, p_actor_ref
  );
  applied := true; duplicate := false; current_revision := v_row.revision + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype; v_id text;
BEGIN
  IF p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_destination NOT IN ('paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory','tombstone_publish','completion_receipt')
    OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_outbox_task';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations WHERE closure_id = p_closure_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  SELECT o.outbox_id INTO v_id FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.destination = p_destination
    AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN outbox_id := v_id; duplicate := true; RETURN NEXT; RETURN; END IF;
  INSERT INTO private.account_closure_outbox(
    closure_id, subject_ref, category_key, destination,
    idempotency_key_hash, payload_ref, max_attempts
  ) VALUES (
    p_closure_id, v_row.subject_ref, p_category_key, p_destination,
    p_idempotency_key_hash, p_payload_ref, p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;
  duplicate := false; RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_account_closure_outbox_v1(
  p_worker_ref text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF private.account_closure_outbox
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  IF p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_lease_seconds NOT BETWEEN 5 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_lease';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_outbox o
  WHERE o.state IN ('pending','retryable_failure')
    AND o.next_attempt_at <= clock_timestamp()
    AND o.attempts < o.max_attempts
  ORDER BY o.next_attempt_at, o.created_at
  LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE private.account_closure_outbox
  SET state = 'leased', attempts = attempts + 1, version = version + 1,
      lease_owner = p_worker_ref,
      lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
      updated_at = clock_timestamp()
  WHERE private.account_closure_outbox.outbox_id = v_row.outbox_id
  RETURNING * INTO v_row;
  RETURN NEXT v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_account_closure_outbox_v1(
  p_outbox_id text,
  p_expected_version bigint,
  p_worker_ref text,
  p_outcome text,
  p_error_code text DEFAULT NULL,
  p_next_attempt_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_outbox
  WHERE outbox_id = p_outbox_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'leased' OR v_row.version <> p_expected_version
    OR v_row.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_row.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'outbox_lease_not_owned_or_expired';
  END IF;
  IF p_outcome NOT IN ('processed','retryable_failure','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_outcome';
  END IF;
  IF p_outcome <> 'processed' AND p_error_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'normalized_outbox_error_code_required';
  END IF;
  IF p_outcome = 'retryable_failure' AND
    (p_next_attempt_at IS NULL OR v_row.attempts >= v_row.max_attempts) THEN
    p_outcome := 'failed';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = p_outcome,
      next_attempt_at = COALESCE(p_next_attempt_at, next_attempt_at),
      last_error_code = CASE WHEN p_outcome = 'processed' THEN NULL ELSE p_error_code END,
      lease_owner = NULL, lease_expires_at = NULL,
      version = version + 1, updated_at = clock_timestamp()
  WHERE outbox_id = p_outbox_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attest_account_restore_sidecar_manifest_v1(
  p_restore_ref text,
  p_expected_tombstone_count integer,
  p_manifest_sha256 text,
  p_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_tombstone_count < 0
    OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_sidecar_manifest';
  END IF;
  UPDATE private.account_restore_quarantines
  SET expected_tombstone_count = p_expected_tombstone_count,
      sidecar_manifest_sha256 = p_manifest_sha256,
      sidecar_manifest_evidence_ref = p_evidence_ref,
      sidecar_manifest_verified = true
  WHERE restore_ref = p_restore_ref AND state = 'quarantined'
    AND traffic_enabled = false AND provider_egress_blocked = true;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_quarantined'; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_account_restore_quarantine_v1(
  p_restore_ref text,
  p_snapshot_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_reference';
  END IF;
  INSERT INTO private.account_restore_quarantines(restore_ref,snapshot_ref)
  VALUES(p_restore_ref,p_snapshot_ref);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_tombstone_replay_v1(
  p_restore_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_disposition_applied boolean,
  p_evidence_ref text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch < 1
    OR (p_disposition_applied AND p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_replay';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines q
    WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
      AND q.traffic_enabled = false AND q.provider_egress_blocked = true
      AND q.sidecar_manifest_verified = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_sidecar_must_be_verified_before_replay';
  END IF;
  INSERT INTO private.account_restore_tombstone_replays(
    restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,evidence_ref
  ) VALUES (
    p_restore_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,p_disposition_applied,p_evidence_ref
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v1(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text,
  p_auth_verified boolean,
  p_rls_verified boolean,
  p_foreign_keys_verified boolean,
  p_billing_links_verified boolean,
  p_export_disabled_verified boolean,
  p_provider_egress_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_expected integer; v_actual integer; v_unapplied integer;
BEGIN
  IF p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;
  SELECT q.expected_tombstone_count INTO v_expected
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
    AND q.traffic_enabled = false AND q.provider_egress_blocked = true
    AND q.sidecar_manifest_verified = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing'; END IF;
  SELECT count(*), count(*) FILTER (WHERE r.disposition_applied = false)
    INTO v_actual, v_unapplied
  FROM private.account_restore_tombstone_replays r WHERE r.restore_ref = p_restore_ref;
  IF v_actual <> v_expected OR v_unapplied <> 0
    OR NOT (p_auth_verified AND p_rls_verified AND p_foreign_keys_verified
      AND p_billing_links_verified AND p_export_disabled_verified AND p_provider_egress_verified) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_validation_incomplete';
  END IF;
  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_receipt_ref text,
  p_actor_ref text,
  p_evidence_ref text
)
RETURNS TABLE(overall_status text, all_data_erased_claim_allowed boolean, receipt_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_category_count integer;
  v_unresolved integer;
  v_retained integer;
  v_assurance_count integer;
  v_assurance_bad integer;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_snapshot_count integer;
  v_unverified_expiry integer;
  v_required_retention timestamptz;
  v_sidecar private.account_closure_tombstone_sidecars%rowtype;
  v_pending_outbox integer;
  v_body jsonb;
  v_hash text;
  v_complete boolean;
BEGIN
  IF p_receipt_ref !~ '^rcpt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_receipt_reference';
  END IF;
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'backup_expiry_pending'
    OR v_closure.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_finalization_state_or_version_conflict';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.status IN ('pending','unverified','failed')),
         count(*) FILTER (WHERE d.status = 'retained')
  INTO v_category_count, v_unresolved, v_retained
  FROM private.account_closure_dispositions d WHERE d.closure_id = p_closure_id;
  IF v_category_count <> 22 OR v_unresolved <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_category_dispositions_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a.verified = false OR a.evidence_ref IS NULL)
  INTO v_assurance_count, v_assurance_bad
  FROM private.account_closure_assurance_evidence a WHERE a.closure_id = p_closure_id;
  IF v_assurance_count <> 5 OR v_assurance_bad <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_cross_system_assurance_incomplete';
  END IF;
  SELECT * INTO v_inventory FROM private.account_closure_backup_inventories
  WHERE closure_id = p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL
    OR (v_inventory.no_preclosure_backups_attested AND EXISTS (
      SELECT 1 FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_backup_inventory_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE s.expiry_verified = false OR s.expires_at IS NULL OR s.evidence_ref IS NULL),
         max(s.expires_at)
  INTO v_snapshot_count, v_unverified_expiry, v_required_retention
  FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id;
  IF v_snapshot_count = 0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'empty_backup_inventory_not_attested';
  END IF;
  IF v_unverified_expiry <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'backup_expiry_unverified';
  END IF;
  v_required_retention := greatest(coalesce(v_required_retention, v_closure.requested_at), v_closure.requested_at)
    + interval '30 days';
  SELECT * INTO v_sidecar FROM private.account_closure_tombstone_sidecars s
  WHERE s.closure_id = p_closure_id
    AND s.immutable_storage_verified = true AND s.readback_verified = true
    AND s.verified_at IS NOT NULL AND s.retention_until >= v_required_retention
  ORDER BY s.verified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'independent_encrypted_tombstone_sidecar_not_verified';
  END IF;
  IF clock_timestamp() < v_required_retention AND NOT EXISTS (
    SELECT 1 FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id
      AND d.category_key = 'storage_and_backups'
      AND d.status = 'retained'
      AND d.retention_until >= v_required_retention
      AND d.retention_basis_code = 'provider_backup_expiry'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'preclosure_backup_retention_must_be_disclosed';
  END IF;
  SELECT count(*) INTO v_pending_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.state NOT IN ('processed','cancelled');
  IF v_pending_outbox <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_outbox_work_unresolved';
  END IF;

  v_complete := v_retained = 0 AND clock_timestamp() >= v_required_retention;
  overall_status := CASE WHEN v_complete THEN 'completed' ELSE 'completed_with_retention' END;
  all_data_erased_claim_allowed := v_complete;
  SELECT jsonb_build_object(
    'schemaVersion','1.1.0',
    'closureRef',v_closure.closure_id,
    'policyVersion',v_closure.policy_version,
    'overallStatus',overall_status,
    'allDataErasedClaimAllowed',all_data_erased_claim_allowed,
    'categoryDispositions',(
      SELECT jsonb_agg(jsonb_build_object(
        'category',d.category_key,'status',d.status,'evidenceRef',d.evidence_ref,
        'retentionBasisCode',d.retention_basis_code,'retentionUntil',d.retention_until
      ) ORDER BY d.category_key)
      FROM private.account_closure_dispositions d WHERE d.closure_id=p_closure_id
    ),
    'backupRetentionUntil',v_required_retention,
    'tombstoneRef',v_sidecar.tombstone_ref,
    'tombstoneStorage',v_sidecar.external_store_code,
    'tombstoneEvidenceRef',v_sidecar.evidence_ref,
    'assuranceEvidence',(
      SELECT jsonb_agg(jsonb_build_object(
        'assurance',a.assurance_key,'evidenceRef',a.evidence_ref
      ) ORDER BY a.assurance_key)
      FROM private.account_closure_assurance_evidence a WHERE a.closure_id=p_closure_id
    ),
    'issuedAt',clock_timestamp()
  ) INTO v_body;
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_completion_receipts(
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    p_receipt_ref,p_closure_id,overall_status,all_data_erased_claim_allowed,
    v_closure.policy_version,22,v_body,v_hash,clock_timestamp()+interval '365 days'+interval '1 second'
  );
  INSERT INTO private.account_closure_events(
    event_id,closure_id,sequence,from_state,to_state,actor_ref,evidence_ref,receipt_ref,details_digest
  ) VALUES (
    'evt_'||replace(gen_random_uuid()::text,'-',''),
    p_closure_id,v_closure.version+1,v_closure.state,'closed_with_receipt',
    p_actor_ref,p_evidence_ref,p_receipt_ref,v_hash
  );
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,
      updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE closure_id=p_closure_id;
  receipt_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_closed_account_subject_ref_v1(
  p_closure_id text,
  p_expected_version bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'closed_with_receipt' OR v_row.version <> p_expected_version
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_closure_receipt_required_before_identity_detachment';
  END IF;
  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_row.subject_ref AND binding_state='active' AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'active_account_subject_binding_not_found';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_account_closure_request_v1(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_account_restore_quarantine_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.create_account_closure_request_v1(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_account_restore_quarantine_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) TO service_role;

COMMIT;
),
  PRIMARY KEY(closure_id, assurance_key)
);

CREATE TABLE IF NOT EXISTS private.account_closure_tombstone_sidecars (
  tombstone_ref text PRIMARY KEY CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  subject_ref text NOT NULL REFERENCES private.account_subject_refs(subject_ref) ON DELETE RESTRICT,
  external_store_code text NOT NULL CHECK (external_store_code IN (
    'dropbox','cloudflare_r2','aws_s3_object_lock','other_external'
  )),
  external_account_ref text NOT NULL CHECK (external_account_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  external_object_ref text NOT NULL CHECK (external_object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{2,511}$'),
  encryption_algorithm text NOT NULL CHECK (encryption_algorithm = 'AES-256-GCM'),
  encryption_key_ref text NOT NULL CHECK (encryption_key_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[a-f0-9]{64}$'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  immutable_storage_verified boolean NOT NULL DEFAULT false,
  readback_verified boolean NOT NULL DEFAULT false,
  retention_until timestamptz NOT NULL,
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (retention_until > created_at),
  CHECK (
    (immutable_storage_verified = true AND readback_verified = true AND verified_at IS NOT NULL)
    OR (verified_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS account_closure_tombstone_sidecars_closure_idx
  ON private.account_closure_tombstone_sidecars(closure_id, retention_until DESC);

CREATE TABLE IF NOT EXISTS private.account_closure_completion_receipts (
  receipt_ref text PRIMARY KEY CHECK (receipt_ref ~ '^rcpt_[A-Za-z0-9_-]{12,96}$'),
  closure_id text NOT NULL UNIQUE REFERENCES private.account_closure_operations(closure_id) ON DELETE RESTRICT,
  overall_status text NOT NULL CHECK (overall_status IN ('completed','completed_with_retention')),
  all_data_erased_claim_allowed boolean NOT NULL,
  policy_version text NOT NULL CHECK (policy_version = '1.1.0'),
  category_count integer NOT NULL CHECK (category_count = 22),
  receipt_body jsonb NOT NULL CHECK (jsonb_typeof(receipt_body) = 'object'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at >= created_at + interval '365 days'),
  CHECK (
    (overall_status = 'completed' AND all_data_erased_claim_allowed = true)
    OR (overall_status = 'completed_with_retention' AND all_data_erased_claim_allowed = false)
  )
);

CREATE TABLE IF NOT EXISTS private.account_restore_quarantines (
  restore_ref text PRIMARY KEY CHECK (restore_ref ~ '^rst_[A-Za-z0-9_-]{12,96}$'),
  snapshot_ref text NOT NULL CHECK (snapshot_ref ~ '^snap_[A-Za-z0-9_-]{12,96}$'),
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','released','blocked')),
  traffic_enabled boolean NOT NULL DEFAULT false,
  provider_egress_blocked boolean NOT NULL DEFAULT true,
  expected_tombstone_count integer,
  sidecar_manifest_sha256 text CHECK (sidecar_manifest_sha256 IS NULL OR sidecar_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  sidecar_manifest_evidence_ref text CHECK (sidecar_manifest_evidence_ref IS NULL OR sidecar_manifest_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  sidecar_manifest_verified boolean NOT NULL DEFAULT false,
  quarantine_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz,
  release_actor_ref text CHECK (release_actor_ref IS NULL OR release_actor_ref ~ '^actor_[A-Za-z0-9_-]{12,96}$'),
  release_evidence_ref text CHECK (release_evidence_ref IS NULL OR release_evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  CHECK (state <> 'released' OR (traffic_enabled = true AND provider_egress_blocked = false AND released_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.account_restore_tombstone_replays (
  restore_ref text NOT NULL REFERENCES private.account_restore_quarantines(restore_ref) ON DELETE RESTRICT,
  tombstone_ref text NOT NULL CHECK (tombstone_ref ~ '^tmb_[A-Za-z0-9_-]{12,96}$'),
  subject_ref text NOT NULL CHECK (subject_ref ~ '^sub_[A-Za-z0-9_-]{12,96}$'),
  closure_epoch bigint NOT NULL CHECK (closure_epoch >= 1),
  disposition_applied boolean NOT NULL DEFAULT false,
  evidence_ref text CHECK (evidence_ref IS NULL OR evidence_ref ~ '^evd_[A-Za-z0-9_-]{12,96}$'),
  replayed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(restore_ref, tombstone_ref),
  CHECK (disposition_applied = false OR evidence_ref IS NOT NULL)
);

ALTER TABLE private.account_closure_category_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_subject_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_disposition_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_backup_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_assurance_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_tombstone_sidecars ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_closure_completion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_quarantines ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_restore_tombstone_replays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.account_closure_category_catalog,
  private.account_subject_refs, private.account_closure_operations,
  private.account_closure_events, private.account_closure_dispositions,
  private.account_closure_disposition_events, private.account_closure_outbox,
  private.account_closure_backup_inventories, private.account_closure_backup_snapshots,
  private.account_closure_assurance_evidence, private.account_closure_tombstone_sidecars,
  private.account_closure_completion_receipts, private.account_restore_quarantines,
  private.account_restore_tombstone_replays
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON private.account_closure_category_catalog TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_subject_refs TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_operations TO service_role;
GRANT SELECT, INSERT ON private.account_closure_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_dispositions TO service_role;
GRANT SELECT, INSERT ON private.account_closure_disposition_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_closure_backup_inventories TO service_role;
GRANT SELECT, INSERT ON private.account_closure_backup_snapshots TO service_role;
GRANT SELECT, INSERT ON private.account_closure_assurance_evidence TO service_role;
GRANT SELECT, INSERT ON private.account_closure_tombstone_sidecars TO service_role;
GRANT SELECT, INSERT ON private.account_closure_completion_receipts TO service_role;
GRANT SELECT, INSERT, UPDATE ON private.account_restore_quarantines TO service_role;
GRANT SELECT, INSERT ON private.account_restore_tombstone_replays TO service_role;

REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
  private.account_closure_events, private.account_closure_disposition_events,
  private.account_closure_backup_snapshots, private.account_closure_tombstone_sidecars,
  private.account_closure_assurance_evidence, private.account_closure_completion_receipts,
  private.account_restore_tombstone_replays
FROM service_role;

CREATE OR REPLACE FUNCTION public.create_account_closure_request_v1(
  p_auth_user_id uuid,
  p_idempotency_key_hash text
)
RETURNS TABLE(closure_id text, subject_ref text, lifecycle_state text, lifecycle_version bigint, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_subject text;
  v_closure text;
  v_event text;
  v_actor text;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_request';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_auth_user_id::text, 0));
  INSERT INTO private.account_subject_refs(auth_user_id)
  VALUES (p_auth_user_id)
  ON CONFLICT (auth_user_id) WHERE auth_user_id IS NOT NULL DO NOTHING;
  SELECT s.subject_ref INTO v_subject
  FROM private.account_subject_refs s
  WHERE s.auth_user_id = p_auth_user_id AND s.binding_state = 'active'
  FOR UPDATE;
  IF v_subject IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'account_subject_binding_unavailable';
  END IF;
  SELECT o.closure_id, o.state, o.version
  INTO closure_id, lifecycle_state, lifecycle_version
  FROM private.account_closure_operations o
  WHERE o.subject_ref = v_subject AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN
    subject_ref := v_subject;
    duplicate := true;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.account_closure_operations o
    WHERE o.subject_ref = v_subject
      AND o.state NOT IN ('closed_with_receipt','failed','cancelled')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'another_closure_request_is_open';
  END IF;

  v_closure := 'clo_' || replace(gen_random_uuid()::text, '-', '');
  v_event := 'evt_' || replace(gen_random_uuid()::text, '-', '');
  v_actor := 'actor_system_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO private.account_closure_operations(
    closure_id, subject_ref, idempotency_key_hash, policy_version, state, version
  ) VALUES (v_closure, v_subject, p_idempotency_key_hash, '1.1.0', 'requested', 1);
  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref
  ) VALUES (v_event, v_closure, 1, NULL, 'requested', v_actor);
  INSERT INTO private.account_closure_dispositions(closure_id, category_key)
  SELECT v_closure, c.category_key
  FROM private.account_closure_category_catalog c
  WHERE c.required = true
  ORDER BY c.category_key;

  closure_id := v_closure;
  subject_ref := v_subject;
  lifecycle_state := 'requested';
  lifecycle_version := 1;
  duplicate := false;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_event_id text,
  p_to_state text,
  p_actor_ref text,
  p_evidence_ref text,
  p_blocker_code text DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_resolution_ref text DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_state text, current_version bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_next text;
  v_resume text;
  v_blocker text;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_transition';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_events e WHERE e.event_id = p_event_id AND e.closure_id = p_closure_id) THEN
    applied := false; duplicate := true; current_state := v_row.state; current_version := v_row.version;
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_version_conflict';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_state_is_terminal';
  END IF;

  v_resume := NULL;
  v_blocker := NULL;
  IF p_to_state = 'blocked' THEN
    IF v_row.state IN ('blocked','closed_with_receipt','failed','cancelled') OR p_blocker_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_blocked_transition';
    END IF;
    v_resume := v_row.state;
    v_blocker := p_blocker_code;
  ELSIF v_row.state = 'blocked' THEN
    IF p_to_state = 'failed' OR p_to_state = 'cancelled' THEN
      IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
      END IF;
    ELSIF p_to_state IS DISTINCT FROM v_row.resume_state
      OR p_resolution_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'blocked_closure_resolution_required';
    END IF;
  ELSIF p_to_state IN ('failed','cancelled') THEN
    IF p_reason_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'closure_reason_required';
    END IF;
  ELSE
    v_next := CASE v_row.state
      WHEN 'requested' THEN 'verified'
      WHEN 'verified' THEN 'activity_frozen'
      WHEN 'activity_frozen' THEN 'export_prepared'
      WHEN 'export_prepared' THEN 'billing_resolved'
      WHEN 'billing_resolved' THEN 'primary_data_disposition'
      WHEN 'primary_data_disposition' THEN 'processor_disposition_pending'
      WHEN 'processor_disposition_pending' THEN 'backup_expiry_pending'
      ELSE NULL
    END;
    IF p_to_state IS DISTINCT FROM v_next OR p_to_state = 'closed_with_receipt' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'non_monotonic_or_skipped_closure_transition';
    END IF;
  END IF;

  INSERT INTO private.account_closure_events(
    event_id, closure_id, sequence, from_state, to_state, actor_ref, evidence_ref,
    blocker_code, reason_code, resolution_ref
  ) VALUES (
    p_event_id, p_closure_id, v_row.version + 1, v_row.state, p_to_state, p_actor_ref,
    p_evidence_ref, v_blocker, p_reason_code, p_resolution_ref
  );
  UPDATE private.account_closure_operations
  SET state = p_to_state,
      version = version + 1,
      last_event_id = p_event_id,
      resume_state = v_resume,
      blocker_code = v_blocker,
      updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id;
  applied := true; duplicate := false; current_state := p_to_state; current_version := v_row.version + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_account_closure_disposition_v1(
  p_closure_id text,
  p_category_key text,
  p_expected_revision bigint,
  p_event_id text,
  p_status text,
  p_actor_ref text,
  p_evidence_ref text DEFAULT NULL,
  p_retention_basis_code text DEFAULT NULL,
  p_retention_until timestamptz DEFAULT NULL
)
RETURNS TABLE(applied boolean, duplicate boolean, current_revision bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_dispositions%rowtype;
BEGIN
  IF p_event_id !~ '^evt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_status NOT IN ('completed','pending','retained','not_applicable','unverified','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_disposition';
  END IF;
  IF EXISTS (SELECT 1 FROM private.account_closure_disposition_events e WHERE e.event_id = p_event_id) THEN
    SELECT d.revision INTO current_revision FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key;
    applied := false; duplicate := true; RETURN NEXT; RETURN;
  END IF;
  SELECT * INTO v_row FROM private.account_closure_dispositions d
  WHERE d.closure_id = p_closure_id AND d.category_key = p_category_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_category_not_found'; END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_disposition_revision_conflict';
  END IF;
  IF p_status IN ('completed','not_applicable') AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' OR p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'completed_disposition_requires_evidence_only';
  END IF;
  IF p_status = 'retained' AND
    (p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
      OR p_retention_basis_code NOT IN ('legal_requirement','provider_backup_expiry','owner_approved_policy')
      OR p_retention_until IS NULL OR p_retention_until <= clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'retained_disposition_requires_approved_basis_and_expiry';
  END IF;
  IF p_status IN ('pending','unverified','failed') AND
    (p_retention_basis_code IS NOT NULL OR p_retention_until IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unresolved_disposition_cannot_set_retention';
  END IF;
  UPDATE private.account_closure_dispositions
  SET status = p_status, evidence_ref = p_evidence_ref,
      retention_basis_code = p_retention_basis_code, retention_until = p_retention_until,
      revision = revision + 1, updated_at = clock_timestamp()
  WHERE closure_id = p_closure_id AND category_key = p_category_key;
  INSERT INTO private.account_closure_disposition_events(
    event_id, closure_id, category_key, prior_status, next_status,
    prior_revision, next_revision, evidence_ref, actor_ref
  ) VALUES (
    p_event_id, p_closure_id, p_category_key, v_row.status, p_status,
    v_row.revision, v_row.revision + 1, p_evidence_ref, p_actor_ref
  );
  applied := true; duplicate := false; current_revision := v_row.revision + 1;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text, duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype; v_id text;
BEGIN
  IF p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$'
    OR p_destination NOT IN ('paypal_subscription_cancel','processor_disposition','log_disposition','backup_inventory','tombstone_publish','completion_receipt')
    OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_outbox_task';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_operations WHERE closure_id = p_closure_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'closure_not_found'; END IF;
  SELECT o.outbox_id INTO v_id FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.destination = p_destination
    AND o.idempotency_key_hash = p_idempotency_key_hash;
  IF FOUND THEN outbox_id := v_id; duplicate := true; RETURN NEXT; RETURN; END IF;
  INSERT INTO private.account_closure_outbox(
    closure_id, subject_ref, category_key, destination,
    idempotency_key_hash, payload_ref, max_attempts
  ) VALUES (
    p_closure_id, v_row.subject_ref, p_category_key, p_destination,
    p_idempotency_key_hash, p_payload_ref, p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;
  duplicate := false; RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_account_closure_outbox_v1(
  p_worker_ref text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF private.account_closure_outbox
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  IF p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_lease_seconds NOT BETWEEN 5 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_lease';
  END IF;
  SELECT * INTO v_row FROM private.account_closure_outbox o
  WHERE o.state IN ('pending','retryable_failure')
    AND o.next_attempt_at <= clock_timestamp()
    AND o.attempts < o.max_attempts
  ORDER BY o.next_attempt_at, o.created_at
  LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE private.account_closure_outbox
  SET state = 'leased', attempts = attempts + 1, version = version + 1,
      lease_owner = p_worker_ref,
      lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
      updated_at = clock_timestamp()
  WHERE private.account_closure_outbox.outbox_id = v_row.outbox_id
  RETURNING * INTO v_row;
  RETURN NEXT v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_account_closure_outbox_v1(
  p_outbox_id text,
  p_expected_version bigint,
  p_worker_ref text,
  p_outcome text,
  p_error_code text DEFAULT NULL,
  p_next_attempt_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_outbox%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_outbox
  WHERE outbox_id = p_outbox_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'leased' OR v_row.version <> p_expected_version
    OR v_row.lease_owner IS DISTINCT FROM p_worker_ref
    OR v_row.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'outbox_lease_not_owned_or_expired';
  END IF;
  IF p_outcome NOT IN ('processed','retryable_failure','failed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_outbox_outcome';
  END IF;
  IF p_outcome <> 'processed' AND p_error_code !~ '^[a-z][a-z0-9_]{0,63}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'normalized_outbox_error_code_required';
  END IF;
  IF p_outcome = 'retryable_failure' AND
    (p_next_attempt_at IS NULL OR v_row.attempts >= v_row.max_attempts) THEN
    p_outcome := 'failed';
  END IF;
  UPDATE private.account_closure_outbox
  SET state = p_outcome,
      next_attempt_at = COALESCE(p_next_attempt_at, next_attempt_at),
      last_error_code = CASE WHEN p_outcome = 'processed' THEN NULL ELSE p_error_code END,
      lease_owner = NULL, lease_expires_at = NULL,
      version = version + 1, updated_at = clock_timestamp()
  WHERE outbox_id = p_outbox_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attest_account_restore_sidecar_manifest_v1(
  p_restore_ref text,
  p_expected_tombstone_count integer,
  p_manifest_sha256 text,
  p_evidence_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_expected_tombstone_count < 0
    OR p_manifest_sha256 !~ '^[a-f0-9]{64}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_sidecar_manifest';
  END IF;
  UPDATE private.account_restore_quarantines
  SET expected_tombstone_count = p_expected_tombstone_count,
      sidecar_manifest_sha256 = p_manifest_sha256,
      sidecar_manifest_evidence_ref = p_evidence_ref,
      sidecar_manifest_verified = true
  WHERE restore_ref = p_restore_ref AND state = 'quarantined'
    AND traffic_enabled = false AND provider_egress_blocked = true;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_not_quarantined'; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_account_restore_quarantine_v1(
  p_restore_ref text,
  p_snapshot_ref text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_restore_ref !~ '^rst_[A-Za-z0-9_-]{12,96}$'
    OR p_snapshot_ref !~ '^snap_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_reference';
  END IF;
  INSERT INTO private.account_restore_quarantines(restore_ref,snapshot_ref)
  VALUES(p_restore_ref,p_snapshot_ref);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_account_restore_tombstone_replay_v1(
  p_restore_ref text,
  p_tombstone_ref text,
  p_subject_ref text,
  p_closure_epoch bigint,
  p_disposition_applied boolean,
  p_evidence_ref text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_tombstone_ref !~ '^tmb_[A-Za-z0-9_-]{12,96}$'
    OR p_subject_ref !~ '^sub_[A-Za-z0-9_-]{12,96}$'
    OR p_closure_epoch < 1
    OR (p_disposition_applied AND p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_tombstone_replay';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines q
    WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
      AND q.traffic_enabled = false AND q.provider_egress_blocked = true
      AND q.sidecar_manifest_verified = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_sidecar_must_be_verified_before_replay';
  END IF;
  INSERT INTO private.account_restore_tombstone_replays(
    restore_ref,tombstone_ref,subject_ref,closure_epoch,disposition_applied,evidence_ref
  ) VALUES (
    p_restore_ref,p_tombstone_ref,p_subject_ref,p_closure_epoch,p_disposition_applied,p_evidence_ref
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_account_restore_quarantine_v1(
  p_restore_ref text,
  p_actor_ref text,
  p_release_evidence_ref text,
  p_auth_verified boolean,
  p_rls_verified boolean,
  p_foreign_keys_verified boolean,
  p_billing_links_verified boolean,
  p_export_disabled_verified boolean,
  p_provider_egress_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_expected integer; v_actual integer; v_unapplied integer;
BEGIN
  IF p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_release_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_restore_release_receipt';
  END IF;
  SELECT q.expected_tombstone_count INTO v_expected
  FROM private.account_restore_quarantines q
  WHERE q.restore_ref = p_restore_ref AND q.state = 'quarantined'
    AND q.traffic_enabled = false AND q.provider_egress_blocked = true
    AND q.sidecar_manifest_verified = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_quarantine_or_sidecar_gate_missing'; END IF;
  SELECT count(*), count(*) FILTER (WHERE r.disposition_applied = false)
    INTO v_actual, v_unapplied
  FROM private.account_restore_tombstone_replays r WHERE r.restore_ref = p_restore_ref;
  IF v_actual <> v_expected OR v_unapplied <> 0
    OR NOT (p_auth_verified AND p_rls_verified AND p_foreign_keys_verified
      AND p_billing_links_verified AND p_export_disabled_verified AND p_provider_egress_verified) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'restore_release_validation_incomplete';
  END IF;
  UPDATE private.account_restore_quarantines
  SET state = 'released', traffic_enabled = true, provider_egress_blocked = false,
      released_at = clock_timestamp(), release_actor_ref = p_actor_ref,
      release_evidence_ref = p_release_evidence_ref
  WHERE restore_ref = p_restore_ref;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_account_closure_v1(
  p_closure_id text,
  p_expected_version bigint,
  p_receipt_ref text,
  p_actor_ref text,
  p_evidence_ref text
)
RETURNS TABLE(overall_status text, all_data_erased_claim_allowed boolean, receipt_sha256 text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_category_count integer;
  v_unresolved integer;
  v_retained integer;
  v_assurance_count integer;
  v_assurance_bad integer;
  v_inventory private.account_closure_backup_inventories%rowtype;
  v_snapshot_count integer;
  v_unverified_expiry integer;
  v_required_retention timestamptz;
  v_sidecar private.account_closure_tombstone_sidecars%rowtype;
  v_pending_outbox integer;
  v_body jsonb;
  v_hash text;
  v_complete boolean;
BEGIN
  IF p_receipt_ref !~ '^rcpt_[A-Za-z0-9_-]{12,96}$'
    OR p_actor_ref !~ '^actor_[A-Za-z0-9_-]{12,96}$'
    OR p_evidence_ref !~ '^evd_[A-Za-z0-9_-]{12,96}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_closure_receipt_reference';
  END IF;
  SELECT * INTO v_closure FROM private.account_closure_operations
  WHERE closure_id = p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_closure.state <> 'backup_expiry_pending'
    OR v_closure.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'closure_finalization_state_or_version_conflict';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE d.status IN ('pending','unverified','failed')),
         count(*) FILTER (WHERE d.status = 'retained')
  INTO v_category_count, v_unresolved, v_retained
  FROM private.account_closure_dispositions d WHERE d.closure_id = p_closure_id;
  IF v_category_count <> 22 OR v_unresolved <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_category_dispositions_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a.verified = false OR a.evidence_ref IS NULL)
  INTO v_assurance_count, v_assurance_bad
  FROM private.account_closure_assurance_evidence a WHERE a.closure_id = p_closure_id;
  IF v_assurance_count <> 5 OR v_assurance_bad <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_cross_system_assurance_incomplete';
  END IF;
  SELECT * INTO v_inventory FROM private.account_closure_backup_inventories
  WHERE closure_id = p_closure_id;
  IF NOT FOUND OR v_inventory.inventory_complete IS DISTINCT FROM true
    OR v_inventory.inventory_evidence_ref IS NULL
    OR (v_inventory.no_preclosure_backups_attested AND EXISTS (
      SELECT 1 FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_backup_inventory_incomplete';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE s.expiry_verified = false OR s.expires_at IS NULL OR s.evidence_ref IS NULL),
         max(s.expires_at)
  INTO v_snapshot_count, v_unverified_expiry, v_required_retention
  FROM private.account_closure_backup_snapshots s WHERE s.closure_id = p_closure_id;
  IF v_snapshot_count = 0 AND v_inventory.no_preclosure_backups_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'empty_backup_inventory_not_attested';
  END IF;
  IF v_unverified_expiry <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'backup_expiry_unverified';
  END IF;
  v_required_retention := greatest(coalesce(v_required_retention, v_closure.requested_at), v_closure.requested_at)
    + interval '30 days';
  SELECT * INTO v_sidecar FROM private.account_closure_tombstone_sidecars s
  WHERE s.closure_id = p_closure_id
    AND s.immutable_storage_verified = true AND s.readback_verified = true
    AND s.verified_at IS NOT NULL AND s.retention_until >= v_required_retention
  ORDER BY s.verified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'independent_encrypted_tombstone_sidecar_not_verified';
  END IF;
  IF clock_timestamp() < v_required_retention AND NOT EXISTS (
    SELECT 1 FROM private.account_closure_dispositions d
    WHERE d.closure_id = p_closure_id
      AND d.category_key = 'storage_and_backups'
      AND d.status = 'retained'
      AND d.retention_until >= v_required_retention
      AND d.retention_basis_code = 'provider_backup_expiry'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'preclosure_backup_retention_must_be_disclosed';
  END IF;
  SELECT count(*) INTO v_pending_outbox
  FROM private.account_closure_outbox o
  WHERE o.closure_id = p_closure_id AND o.state NOT IN ('processed','cancelled');
  IF v_pending_outbox <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closure_outbox_work_unresolved';
  END IF;

  v_complete := v_retained = 0 AND clock_timestamp() >= v_required_retention;
  overall_status := CASE WHEN v_complete THEN 'completed' ELSE 'completed_with_retention' END;
  all_data_erased_claim_allowed := v_complete;
  SELECT jsonb_build_object(
    'schemaVersion','1.1.0',
    'closureRef',v_closure.closure_id,
    'policyVersion',v_closure.policy_version,
    'overallStatus',overall_status,
    'allDataErasedClaimAllowed',all_data_erased_claim_allowed,
    'categoryDispositions',(
      SELECT jsonb_agg(jsonb_build_object(
        'category',d.category_key,'status',d.status,'evidenceRef',d.evidence_ref,
        'retentionBasisCode',d.retention_basis_code,'retentionUntil',d.retention_until
      ) ORDER BY d.category_key)
      FROM private.account_closure_dispositions d WHERE d.closure_id=p_closure_id
    ),
    'backupRetentionUntil',v_required_retention,
    'tombstoneRef',v_sidecar.tombstone_ref,
    'tombstoneStorage',v_sidecar.external_store_code,
    'tombstoneEvidenceRef',v_sidecar.evidence_ref,
    'assuranceEvidence',(
      SELECT jsonb_agg(jsonb_build_object(
        'assurance',a.assurance_key,'evidenceRef',a.evidence_ref
      ) ORDER BY a.assurance_key)
      FROM private.account_closure_assurance_evidence a WHERE a.closure_id=p_closure_id
    ),
    'issuedAt',clock_timestamp()
  ) INTO v_body;
  v_hash := encode(extensions.digest(convert_to(v_body::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_completion_receipts(
    receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed,
    policy_version,category_count,receipt_body,receipt_sha256,expires_at
  ) VALUES (
    p_receipt_ref,p_closure_id,overall_status,all_data_erased_claim_allowed,
    v_closure.policy_version,22,v_body,v_hash,clock_timestamp()+interval '365 days'+interval '1 second'
  );
  INSERT INTO private.account_closure_events(
    event_id,closure_id,sequence,from_state,to_state,actor_ref,evidence_ref,receipt_ref,details_digest
  ) VALUES (
    'evt_'||replace(gen_random_uuid()::text,'-',''),
    p_closure_id,v_closure.version+1,v_closure.state,'closed_with_receipt',
    p_actor_ref,p_evidence_ref,p_receipt_ref,v_hash
  );
  UPDATE private.account_closure_operations
  SET state='closed_with_receipt',version=version+1,
      updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE closure_id=p_closure_id;
  receipt_sha256 := v_hash;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_closed_account_subject_ref_v1(
  p_closure_id text,
  p_expected_version bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE v_row private.account_closure_operations%rowtype;
BEGIN
  SELECT * INTO v_row FROM private.account_closure_operations
  WHERE closure_id=p_closure_id FOR UPDATE;
  IF NOT FOUND OR v_row.state <> 'closed_with_receipt' OR v_row.version <> p_expected_version
    OR NOT EXISTS (SELECT 1 FROM private.account_closure_completion_receipts r WHERE r.closure_id=p_closure_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'verified_closure_receipt_required_before_identity_detachment';
  END IF;
  UPDATE private.account_subject_refs
  SET auth_user_id=NULL,binding_state='detached',detached_at=clock_timestamp()
  WHERE subject_ref=v_row.subject_ref AND binding_state='active' AND auth_user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'active_account_subject_binding_not_found';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_account_closure_request_v1(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.start_account_restore_quarantine_v1(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.create_account_closure_request_v1(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_account_closure_v1(text,bigint,text,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_account_closure_disposition_v1(text,text,bigint,text,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_v1(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_account_closure_outbox_v1(text,bigint,text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_account_restore_quarantine_v1(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.attest_account_restore_sidecar_manifest_v1(text,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_restore_tombstone_replay_v1(text,text,text,bigint,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_restore_quarantine_v1(text,text,text,boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_account_closure_v1(text,bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.detach_closed_account_subject_ref_v1(text,bigint) TO service_role;

COMMIT;
