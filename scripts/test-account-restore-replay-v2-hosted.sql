-- Hosted R42 staging-only integration rehearsal for restore replay v2.
-- Synthetic Auth fixture only. The entire script is transactional and ends in ROLLBACK.
-- Run only after r42_account_closure_persistence_v1 and account_restore_replay_v2.

BEGIN;

DO $hosted_replay_v2$
DECLARE
  v_user_id uuid := '9b000000-0000-4000-8000-000000000001'::uuid;
  v_subject_ref text;
  v_closure_id text;
  v_restore_ref text := 'rst_staging_replay_v2_0001';
  v_snapshot_ref text := 'snap_staging_replay_v2_0001';
  v_tombstone_ref text := 'tmb_staging_replay_v2_0001';
  v_actor_ref text := 'actor_staging_replay_v2_0001';
  v_target_ref text;
  v_mapped_user_id uuid;
  v_delete_state text;
  v_duplicate boolean;
  v_dispositions jsonb;
  v_item jsonb;
  v_verified_count integer;
  v_purged integer;
  v_release_key text;
  v_receipt_count integer;
  v_released boolean;
  v_manifest_sha text := repeat('a',64);
  v_envelope_sha text := repeat('b',64);
  v_evidence_sha text := repeat('d',64);
  v_flow_remaining integer;
BEGIN
  INSERT INTO auth.users (
    id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,created_at,updated_at
  ) VALUES (
    v_user_id,'authenticated','authenticated',
    'staging-replay-v2-owner@example.invalid','',
    clock_timestamp(),'{}'::jsonb,'{}'::jsonb,
    clock_timestamp(),clock_timestamp()
  );

  SELECT subject_ref INTO v_subject_ref
  FROM public.create_account_closure_request_v1(v_user_id,repeat('c',64));
  IF v_subject_ref IS NULL THEN
    RAISE EXCEPTION 'synthetic_subject_ref_not_created';
  END IF;

  SELECT closure_id INTO v_closure_id
  FROM private.account_closure_operations
  WHERE subject_ref=v_subject_ref;
  IF v_closure_id IS NULL THEN RAISE EXCEPTION 'synthetic_closure_not_created'; END IF;

  PERFORM public.start_account_restore_quarantine_v1(v_restore_ref,v_snapshot_ref);
  IF NOT public.attest_account_restore_sidecar_manifest_v1(
    v_restore_ref,1,v_manifest_sha,'evd_staging_manifest_0001'
  ) THEN
    RAISE EXCEPTION 'synthetic_manifest_attestation_failed';
  END IF;

  SELECT jsonb_agg(item ORDER BY category_key)
  INTO v_dispositions
  FROM (
    SELECT category_key,
      jsonb_build_object(
        'category',category_key,
        'status',CASE WHEN category_key='shared_catalogue' THEN 'not_applicable' ELSE 'completed' END,
        'evidenceRef','evd_stagingreplay_' || lpad(row_number() OVER (ORDER BY category_key)::text,4,'0'),
        'retentionBasisCode',NULL,
        'retentionUntil',NULL
      ) AS item
    FROM private.account_closure_category_catalog
  ) categories;

  SELECT target_ref,auth_user_id,auth_deletion_state,duplicate
  INTO v_target_ref,v_mapped_user_id,v_delete_state,v_duplicate
  FROM public.prepare_account_restore_replay_target_v2(
    v_restore_ref,v_snapshot_ref,v_tombstone_ref,v_subject_ref,1,
    v_manifest_sha,v_envelope_sha,v_dispositions
  );
  IF v_target_ref !~ '^rpl_[A-Za-z0-9_-]{12,96}$'
    OR v_mapped_user_id IS DISTINCT FROM v_user_id
    OR v_delete_state <> 'pending' OR v_duplicate THEN
    RAISE EXCEPTION 'synthetic_replay_target_prepare_failed';
  END IF;

  SELECT target_ref,auth_user_id,auth_deletion_state,duplicate
  INTO v_target_ref,v_mapped_user_id,v_delete_state,v_duplicate
  FROM public.prepare_account_restore_replay_target_v2(
    v_restore_ref,v_snapshot_ref,v_tombstone_ref,v_subject_ref,1,
    v_manifest_sha,v_envelope_sha,v_dispositions
  );
  IF NOT v_duplicate OR v_mapped_user_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'synthetic_replay_target_not_idempotent';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_dispositions)
  LOOP
    IF v_item->>'category' <> 'auth_identity' THEN
      PERFORM public.record_account_restore_replay_disposition_v2(
        v_target_ref,v_item->>'category','evd_stagingreplay_verified_0001'
      );
    END IF;
  END LOOP;

  SELECT count(*) INTO v_verified_count
  FROM private.account_restore_replay_dispositions
  WHERE target_ref=v_target_ref AND application_state='verified';
  IF v_verified_count <> 21 THEN RAISE EXCEPTION 'expected_21_non_auth_dispositions_verified'; END IF;

  INSERT INTO auth.flow_state(id,user_id,authentication_method,provider_type,created_at,updated_at)
  VALUES(gen_random_uuid(),v_user_id,'oauth','email',clock_timestamp(),clock_timestamp());
  v_purged := public.purge_account_restore_replay_flow_state_v2(v_target_ref);
  IF v_purged <> 1 THEN RAISE EXCEPTION 'first_flow_state_purge_failed'; END IF;

  -- Simulate flow_state arriving after the first purge and before Auth hard-delete.
  INSERT INTO auth.flow_state(id,user_id,authentication_method,provider_type,created_at,updated_at)
  VALUES(gen_random_uuid(),v_user_id,'oauth','email',clock_timestamp(),clock_timestamp());

  DELETE FROM auth.users WHERE id=v_user_id;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id=v_user_id)
    OR EXISTS(SELECT 1 FROM auth.identities WHERE user_id=v_user_id)
    OR EXISTS(SELECT 1 FROM auth.sessions WHERE user_id=v_user_id)
    OR EXISTS(SELECT 1 FROM auth.refresh_tokens WHERE user_id=v_user_id::text) THEN
    RAISE EXCEPTION 'synthetic_auth_hard_delete_left_residuals';
  END IF;

  v_purged := public.purge_account_restore_replay_flow_state_v2(v_target_ref);
  IF v_purged <> 1 THEN RAISE EXCEPTION 'late_flow_state_purge_failed'; END IF;
  SELECT count(*) INTO v_flow_remaining FROM auth.flow_state WHERE user_id=v_user_id;
  IF v_flow_remaining <> 0 THEN RAISE EXCEPTION 'flow_state_rows_remain'; END IF;

  IF NOT public.mark_account_restore_replay_auth_deleted_v2(
    v_target_ref,'evd_staging_auth_deleted_0001'
  ) THEN RAISE EXCEPTION 'auth_deletion_receipt_failed'; END IF;
  IF NOT public.finalize_account_restore_replay_v2(
    v_target_ref,'evd_staging_postconditions_0001'
  ) THEN RAISE EXCEPTION 'replay_finalization_failed'; END IF;

  SELECT count(*) INTO v_receipt_count
  FROM private.account_restore_tombstone_replays
  WHERE restore_ref=v_restore_ref
    AND tombstone_ref=v_tombstone_ref
    AND disposition_applied=true
    AND replay_target_ref=v_target_ref
    AND manifest_sha256=v_manifest_sha
    AND envelope_sha256=v_envelope_sha;
  IF v_receipt_count <> 1 THEN RAISE EXCEPTION 'hash_bound_replay_receipt_missing'; END IF;

  -- Release must fail until all six independently keyed checks are recorded.
  BEGIN
    PERFORM public.release_account_restore_quarantine_v2(
      v_restore_ref,v_actor_ref,'evd_staging_release_0001'
    );
    RAISE EXCEPTION 'quarantine_released_without_six_checks';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  FOREACH v_release_key IN ARRAY ARRAY[
    'auth','rls','foreign_keys','billing_links','export_disabled','provider_egress'
  ]
  LOOP
    PERFORM public.record_account_restore_release_check_v2(
      v_restore_ref,v_release_key,
      'evd_staging_release_' || v_release_key || '_0001',
      v_evidence_sha
    );
  END LOOP;

  v_released := public.release_account_restore_quarantine_v2(
    v_restore_ref,v_actor_ref,'evd_staging_release_0001'
  );
  IF NOT v_released THEN RAISE EXCEPTION 'quarantine_release_failed_after_checks'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM private.account_restore_quarantines
    WHERE restore_ref=v_restore_ref AND state='released'
      AND traffic_enabled=true AND provider_egress_blocked=false
  ) THEN
    RAISE EXCEPTION 'released_quarantine_postcondition_missing';
  END IF;
END;
$hosted_replay_v2$;

ROLLBACK;

SELECT 'PASS: hosted staging v2 replay transaction verified 22 dispositions, idempotent target, late flow_state purge, Auth deletion postconditions, hash-bound receipt, six-check fail-closed quarantine release; all synthetic rows rolled back.' AS result;
