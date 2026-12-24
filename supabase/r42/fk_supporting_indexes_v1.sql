-- R42 foreign-key supporting indexes v1.
-- Additive btree indexes for the production 29-migration baseline and GEA candidate.
-- No staging-only account-closure or account-restore tables are included.
-- user_entitlements_created_by_idx intentionally reuses the established name
-- already present in Acceptance; IF NOT EXISTS keeps that replay idempotent.

CREATE INDEX IF NOT EXISTS r42_fk_curriculum_crosswalks_profile_id_idx
  ON private.curriculum_crosswalks (profile_id);
CREATE INDEX IF NOT EXISTS r42_fk_curriculum_crosswalks_source_id_idx
  ON private.curriculum_crosswalks (source_id);
CREATE INDEX IF NOT EXISTS r42_fk_curriculum_ingestion_runs_source_id_idx
  ON private.curriculum_ingestion_runs (source_id);
CREATE INDEX IF NOT EXISTS r42_fk_curriculum_profiles_system_code_idx
  ON private.curriculum_profiles (system_code);
CREATE INDEX IF NOT EXISTS r42_fk_curriculum_progression_observations_source_id_idx
  ON private.curriculum_progression_observations (source_id);
CREATE INDEX IF NOT EXISTS r42_fk_curriculum_sources_profile_id_idx
  ON private.curriculum_sources (profile_id);

CREATE INDEX IF NOT EXISTS r42_fk_learner_relationships_tenant_ref_idx
  ON private.learner_relationships (tenant_ref);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_competency_crosswalks_pack_version_idx
  ON private.learning_evidence_competency_crosswalks (pack_id, pack_version);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_disclosure_events_actor_user_id_idx
  ON private.learning_evidence_disclosure_events (actor_user_id);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_disclosure_events_tenant_ref_idx
  ON private.learning_evidence_disclosure_events (tenant_ref);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_identity_refs_auth_user_id_idx
  ON private.learning_evidence_identity_refs (auth_user_id);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_identity_refs_tenant_ref_idx
  ON private.learning_evidence_identity_refs (tenant_ref);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_purpose_policy_mappings_tenant_ref_idx
  ON private.learning_evidence_purpose_policy_mappings (tenant_ref);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_tenant_event_refs_user_id_idx
  ON private.learning_evidence_tenant_event_refs (user_id);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_tenant_event_refs_source_event_user_id_idx
  ON private.learning_evidence_tenant_event_refs (source_event_id, user_id);
CREATE INDEX IF NOT EXISTS r42_fk_learning_evidence_tutor_policy_provenance_event_user_id_idx
  ON private.learning_evidence_tutor_policy_provenance (event_id, user_id);
CREATE INDEX IF NOT EXISTS r42_fk_learning_record_eligibility_events_reviewer_user_id_idx
  ON public.learning_record_eligibility_events (reviewer_user_id);

CREATE INDEX IF NOT EXISTS r42_fk_provider_directory_submissions_owner_id_idx
  ON public.provider_directory_submissions (owner_id);
CREATE INDEX IF NOT EXISTS r42_fk_provider_directory_submissions_reviewed_by_idx
  ON public.provider_directory_submissions (reviewed_by);
CREATE INDEX IF NOT EXISTS r42_fk_resource_contribution_audit_actor_id_idx
  ON public.resource_contribution_audit (actor_id);
CREATE INDEX IF NOT EXISTS r42_fk_resource_contribution_audit_submission_id_idx
  ON public.resource_contribution_audit (submission_id);
CREATE INDEX IF NOT EXISTS r42_fk_resource_contribution_items_category_id_idx
  ON public.resource_contribution_items (category_id);
CREATE INDEX IF NOT EXISTS r42_fk_resource_contribution_items_resource_id_idx
  ON public.resource_contribution_items (resource_id);
CREATE INDEX IF NOT EXISTS r42_fk_resource_contribution_submissions_reviewed_by_idx
  ON public.resource_contribution_submissions (reviewed_by);

-- Present on Acceptance but absent from the current production baseline.
CREATE INDEX IF NOT EXISTS user_entitlements_created_by_idx
  ON public.user_entitlements (created_by);
