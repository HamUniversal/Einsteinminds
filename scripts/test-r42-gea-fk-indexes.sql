-- Verifies all targeted baseline and GEA foreign keys have valid btree coverage.
-- Only run against the disposable full-baseline local Supabase validation database.
BEGIN;
CREATE TEMP TABLE r42_expected_fk_indexes (
  schema_name text NOT NULL,
  table_name text NOT NULL,
  constraint_name text NOT NULL,
  fk_columns text[] NOT NULL
) ON COMMIT DROP;

INSERT INTO r42_expected_fk_indexes VALUES
  ('private','curriculum_crosswalks','curriculum_crosswalks_profile_id_fkey',ARRAY['profile_id']),
  ('private','curriculum_crosswalks','curriculum_crosswalks_source_id_fkey',ARRAY['source_id']),
  ('private','curriculum_ingestion_runs','curriculum_ingestion_runs_source_id_fkey',ARRAY['source_id']),
  ('private','curriculum_profiles','curriculum_profiles_system_code_fkey',ARRAY['system_code']),
  ('private','curriculum_progression_observations','curriculum_progression_observations_source_id_fkey',ARRAY['source_id']),
  ('private','curriculum_sources','curriculum_sources_profile_id_fkey',ARRAY['profile_id']),
  ('private','learner_relationships','learner_relationships_tenant_ref_fkey',ARRAY['tenant_ref']),
  ('private','learning_evidence_competency_crosswalks','learning_evidence_crosswalk_pack_fkey',ARRAY['pack_id','pack_version']),
  ('private','learning_evidence_disclosure_events','learning_evidence_disclosure_events_actor_user_id_fkey',ARRAY['actor_user_id']),
  ('private','learning_evidence_disclosure_events','learning_evidence_disclosure_events_tenant_ref_fkey',ARRAY['tenant_ref']),
  ('private','learning_evidence_identity_refs','learning_evidence_identity_refs_auth_user_id_fkey',ARRAY['auth_user_id']),
  ('private','learning_evidence_identity_refs','learning_evidence_identity_refs_tenant_ref_fkey',ARRAY['tenant_ref']),
  ('private','learning_evidence_purpose_policy_mappings','learning_evidence_purpose_policy_mappings_tenant_ref_fkey',ARRAY['tenant_ref']),
  ('private','learning_evidence_tenant_event_refs','learning_evidence_tenant_event_refs_user_id_fkey',ARRAY['user_id']),
  ('private','learning_evidence_tenant_event_refs','learning_evidence_tenant_event_source_fkey',ARRAY['source_event_id','user_id']),
  ('private','learning_evidence_tutor_policy_provenance','learning_evidence_tutor_policy_event_user_fkey',ARRAY['event_id','user_id']),
  ('public','provider_directory_submissions','provider_directory_submissions_owner_id_fkey',ARRAY['owner_id']),
  ('public','provider_directory_submissions','provider_directory_submissions_reviewed_by_fkey',ARRAY['reviewed_by']),
  ('public','resource_contribution_audit','resource_contribution_audit_actor_id_fkey',ARRAY['actor_id']),
  ('public','resource_contribution_audit','resource_contribution_audit_submission_id_fkey',ARRAY['submission_id']),
  ('public','resource_contribution_items','resource_contribution_items_category_id_fkey',ARRAY['category_id']),
  ('public','resource_contribution_items','resource_contribution_items_resource_id_fkey',ARRAY['resource_id']),
  ('public','resource_contribution_submissions','resource_contribution_submissions_reviewed_by_fkey',ARRAY['reviewed_by']),
  ('public','user_entitlements','user_entitlements_created_by_fkey',ARRAY['created_by']),
  ('private','account_closure_disposition_events','account_closure_disposition_events_closure_id_category_key_fkey',ARRAY['closure_id','category_key']),
  ('private','account_closure_dispositions','account_closure_dispositions_category_key_fkey',ARRAY['category_key']),
  ('private','account_closure_outbox','account_closure_outbox_category_key_fkey',ARRAY['category_key']),
  ('private','account_closure_outbox','account_closure_outbox_subject_ref_fkey',ARRAY['subject_ref']),
  ('private','account_closure_tombstone_sidecars','account_closure_tombstone_sidecars_subject_ref_fkey',ARRAY['subject_ref']);

DO $r42_fk_index_audit$
DECLARE
  v_expected integer;
  v_missing_constraints integer;
  v_missing_indexes integer;
BEGIN
  SELECT count(*) INTO v_expected FROM r42_expected_fk_indexes;
  IF v_expected <> 29 THEN
    RAISE EXCEPTION 'r42_fk_index_expected_fixture_count_invalid: %', v_expected;
  END IF;

  SELECT count(*) INTO v_missing_constraints
  FROM r42_expected_fk_indexes e
  LEFT JOIN LATERAL (
    SELECT con.oid, array_agg(att.attname::text ORDER BY k.ord) AS fk_columns
    FROM pg_constraint con
    JOIN pg_class tbl ON tbl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute att ON att.attrelid = tbl.oid AND att.attnum = k.attnum
    WHERE con.contype = 'f'
      AND ns.nspname = e.schema_name
      AND tbl.relname = e.table_name
      AND con.conname = e.constraint_name
    GROUP BY con.oid
  ) actual ON true
  WHERE actual.oid IS NULL OR actual.fk_columns IS DISTINCT FROM e.fk_columns;

  IF v_missing_constraints <> 0 THEN
    RAISE EXCEPTION 'r42_fk_index_constraint_fixture_mismatch: %', v_missing_constraints;
  END IF;

  SELECT count(*) INTO v_missing_indexes
  FROM r42_expected_fk_indexes e
  JOIN pg_namespace ns ON ns.nspname = e.schema_name
  JOIN pg_class tbl ON tbl.relnamespace = ns.oid AND tbl.relname = e.table_name
  JOIN pg_constraint con
    ON con.conrelid = tbl.oid
   AND con.conname = e.constraint_name
   AND con.contype = 'f'
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_am am ON am.oid = idx.relam
    WHERE i.indrelid = tbl.oid
      AND am.amname = 'btree'
      AND i.indisvalid AND i.indisready
      AND i.indpred IS NULL AND i.indexprs IS NULL
      AND i.indnkeyatts >= cardinality(con.conkey)
      AND ARRAY(
        SELECT x.attnum
        FROM unnest(i.indkey) WITH ORDINALITY AS x(attnum, ord)
        WHERE x.ord <= cardinality(con.conkey)
        ORDER BY x.ord
      ) = con.conkey::smallint[]
  );

  IF v_missing_indexes <> 0 THEN
    RAISE EXCEPTION 'r42_fk_index_coverage_missing: %', v_missing_indexes;
  END IF;

  RAISE NOTICE 'R42_GEA_FK_INDEX_AUDIT_PASS: all 29 production-baseline, GEA and account-closure foreign keys have valid leading-column btree coverage';
END;
$r42_fk_index_audit$;
ROLLBACK;
