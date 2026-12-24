-- Production GEA candidate migration 20261225143000.
-- Derived from reviewed source module: supabase/r42/account_export_snapshot_v2_gea.sql
-- Source Git blob SHA-1: 7063a187d1a06dfc36d9f695c239240df60b5815
-- Adds owner-scoped snapshot reads for GEA tenancy and learner evidence.
-- No client table access, no learner capture activation, and no provider deletion claims.
-- Single-command, owner-scoped account-export preview snapshot.
-- SECURITY INVOKER requires the caller to hold the narrow grants for these tables.
-- STABLE makes all internal SELECTs use the calling command's MVCC snapshot.
-- The private schema remains unexposed to the Supabase Data API.
CREATE OR REPLACE FUNCTION public.account_export_snapshot_v1(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_sources jsonb;
  v_query_limit constant integer := 5001;
  v_max_rows constant integer := 5000;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A verified account owner is required'
      USING ERRCODE = '22023';
  END IF;

  -- All mapped source collections are read inside this single SELECT statement.
  SELECT jsonb_build_object(
    'profile', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, display_name, created_at
          FROM public.profiles WHERE id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'cloud_workspace', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.user_id)
        FROM (
          SELECT user_id, state, created_at, updated_at
          FROM public.user_workspaces WHERE user_id = p_user_id
          ORDER BY user_id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'ask_usage', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.user_id, rows.usage_date)
        FROM (
          SELECT user_id, usage_date, prompts_used, updated_at
          FROM private.ask_usage_daily WHERE user_id = p_user_id
          ORDER BY user_id, usage_date LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'entitlements', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.user_id)
        FROM (
          SELECT user_id, plan_key, billing_cycle, status, starts_at,
                 expires_at, source, updated_at
          FROM public.user_entitlements WHERE user_id = p_user_id
          ORDER BY user_id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'paypal_subscription_metadata', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, user_id, paypal_subscription_id, paypal_plan_id, plan_key,
                 status, payer_email, next_billing_time, last_payment_at,
                 payment_status, cancel_requested_at, created_at, updated_at
          FROM public.paypal_subscriptions WHERE user_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'institutional_access_request', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, user_id, organization_name, contact_email, contact_role,
                 estimated_seats, message, consent_to_contact, status, created_at
          FROM public.institutional_access_requests WHERE user_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'provider_directory_submission', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, owner_id, display_name, provider_type, website, biography,
                 languages, subjects, learning_stages, status, note,
                 reviewed_at, created_at, updated_at
          FROM public.provider_directory_submissions WHERE owner_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'resource_contribution_submission', jsonb_build_object(
      'submissions', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, contributor_id, name, status, records, record_count,
                 note, reviewed_at, created_at, updated_at
          FROM public.resource_contribution_submissions WHERE contributor_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb),
      'items', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.submission_id, rows.resource_id, rows.category_id)
        FROM (
          SELECT child.submission_id, child.resource_id, child.category_id,
                 child.created_resource, child.created_category_link, child.created_at
          FROM public.resource_contribution_items AS child
          WHERE child.submission_id IN (
            SELECT parent.id
            FROM public.resource_contribution_submissions AS parent
            WHERE parent.contributor_id = p_user_id
          )
          ORDER BY child.submission_id, child.resource_id, child.category_id
          LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb),
      'audit', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT audit.id, audit.submission_id, audit.action,
                 audit.affected_count, audit.created_at
          FROM public.resource_contribution_audit AS audit
          WHERE audit.submission_id IN (
            SELECT parent.id
            FROM public.resource_contribution_submissions AS parent
            WHERE parent.contributor_id = p_user_id
          )
          ORDER BY audit.id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    )
  ) INTO v_sources;

  -- Never return a silently truncated category: overflow invalidates the snapshot.
  IF jsonb_array_length(v_sources->'profile'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'cloud_workspace'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'ask_usage'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'entitlements'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'paypal_subscription_metadata'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'institutional_access_request'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'provider_directory_submission'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'submissions') > v_max_rows
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'items') > v_max_rows
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'audit') > v_max_rows THEN
    RAISE EXCEPTION 'Account export snapshot exceeds the per-collection row limit'
      USING ERRCODE = '54000';
  END IF;

  RETURN jsonb_build_object(
    'snapshot', jsonb_build_object(
      'owner_subject', p_user_id::text,
      'captured_at', statement_timestamp(),
      'consistency', 'postgres_stable_function_statement_snapshot'
    ),
    'sources', v_sources
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.account_export_snapshot_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.account_export_snapshot_v1(uuid)
  TO service_role;

COMMENT ON FUNCTION public.account_export_snapshot_v1(uuid) IS
  'Single STABLE server-only account export snapshot. SECURITY INVOKER, verified owner-scoped, unexposed private schema, 5,000 rows maximum per collection; excludes browser-device state.';


CREATE OR REPLACE FUNCTION public.account_export_snapshot_v2(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_base jsonb;
  v_saved_resources jsonb;
  v_tenant jsonb;
  v_learning jsonb;
  v_max_rows constant integer := 5000;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A verified account owner is required'
      USING ERRCODE = '22023';
  END IF;

  -- Reuse the same stable statement snapshot; all owner predicates are applied
  -- in SQL from the server-verified subject, never from request fields.
  v_base := public.account_export_snapshot_v1(p_user_id);

  -- Reconstruct saved resource metadata from saved IDs in either authenticated
  -- workspace writer shape: the current app stores state.user.saved; Classic
  -- stores state.saved in the owner-scoped user_workspaces row. Never read the
  -- legacy browser-wide or guest-only storage keys.
  SELECT COALESCE(jsonb_agg(to_jsonb(rows) ORDER BY rows.id), '[]'::jsonb)
  INTO v_saved_resources
  FROM (
    SELECT
      p_user_id AS owner_user_id,
      r.id, r.canonical_url, r.official_domain, r.name, r.resource_type,
      r.directory_description, r.provider_introduction, r.intro_status,
      r.intro_source_url, r.intro_language, r.original_language,
      r.supported_languages, r.country_or_region, r.cost_model, r.pricing_url,
      r.accessibility_metadata, r.licensing_metadata, r.privacy_url,
      r.evidence_status, r.source_status, r.editorial_status, r.learning_stages,
      r.learning_stage_evidence_url, r.learning_stage_reviewed_at, r.is_published,
      r.first_seen_at, r.last_checked_at, r.last_successful_link_check,
      r.created_at, r.updated_at
    FROM public.resources AS r
    WHERE EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(
        (
          CASE
            WHEN jsonb_typeof(
              v_base->'sources'->'cloud_workspace'->'records'->0->'state'->'user'->'saved'
            ) = 'array'
              THEN v_base->'sources'->'cloud_workspace'->'records'->0->'state'->'user'->'saved'
            ELSE '[]'::jsonb
          END
        ) ||
        (
          CASE
            WHEN jsonb_typeof(
              v_base->'sources'->'cloud_workspace'->'records'->0->'state'->'saved'
            ) = 'array'
              THEN v_base->'sources'->'cloud_workspace'->'records'->0->'state'->'saved'
            ELSE '[]'::jsonb
          END
        )
      ) AS saved_id(value)
      WHERE saved_id.value = r.id::text
    )
    ORDER BY r.id
    LIMIT v_max_rows + 1
  ) AS rows;

  IF jsonb_array_length(v_saved_resources) > v_max_rows THEN
    RAISE EXCEPTION 'Saved-resource account export exceeds the per-collection row limit'
      USING ERRCODE = '54000';
  END IF;

  SELECT jsonb_build_object(
    'principals', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', p.auth_user_id,
        'principal_ref', p.principal_ref,
        'status', p.status,
        'created_at', p.created_at,
        'updated_at', p.updated_at
      ) ORDER BY p.principal_ref)
      FROM private.learning_principal_refs p
      WHERE p.auth_user_id = p_user_id
    ), '[]'::jsonb),
    'role_grants', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', p.auth_user_id,
        'grant_id', g.grant_id,
        'tenant_ref', t.tenant_ref,
        'tenant_type', t.tenant_type,
        'tenant_display_name', t.display_name,
        'tenant_jurisdiction', t.jurisdiction,
        'role_key', g.role_key,
        'scope_type', g.scope_type,
        'scope_ref_count', cardinality(g.resource_refs),
        'include_descendants', g.include_descendants,
        'capabilities', g.capabilities,
        'status', g.status,
        'verification_status', g.verification_status,
        'verification_method', g.verification_method,
        'policy_version', g.policy_version,
        'issued_at', g.issued_at,
        'valid_from', g.valid_from,
        'expires_at', g.expires_at,
        'revoked_at', g.revoked_at
      ) ORDER BY g.issued_at, g.grant_id)
      FROM private.learning_principal_refs p
      JOIN private.tenant_role_grants g ON g.principal_ref = p.principal_ref
      JOIN private.tenant_registry t ON t.tenant_ref = g.tenant_ref
      WHERE p.auth_user_id = p_user_id
    ), '[]'::jsonb),
    'learner_relationships', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at, r.relationship_id)
      FROM (
        SELECT
          p.auth_user_id AS owner_user_id,
          lr.relationship_id,
          'account_is_principal'::text AS account_position,
          lr.relationship_type,
          lr.status,
          lr.jurisdiction,
          lr.verification_status,
          lr.verification_method,
          lr.policy_version,
          lr.valid_from,
          lr.expires_at,
          lr.revoked_at,
          lr.created_at,
          t.display_name AS tenant_display_name,
          t.tenant_type AS tenant_type
        FROM private.learner_relationships lr
        JOIN private.learning_principal_refs p ON p.principal_ref = lr.principal_ref
        LEFT JOIN private.tenant_registry t ON t.tenant_ref = lr.tenant_ref
        WHERE p.auth_user_id = p_user_id
        UNION ALL
        SELECT
          p.auth_user_id AS owner_user_id,
          lr.relationship_id,
          'account_is_learner'::text AS account_position,
          lr.relationship_type,
          lr.status,
          lr.jurisdiction,
          lr.verification_status,
          lr.verification_method,
          lr.policy_version,
          lr.valid_from,
          lr.expires_at,
          lr.revoked_at,
          lr.created_at,
          t.display_name AS tenant_display_name,
          t.tenant_type AS tenant_type
        FROM private.learner_relationships lr
        JOIN private.learning_principal_refs p ON p.principal_ref = lr.learner_ref
        LEFT JOIN private.tenant_registry t ON t.tenant_ref = lr.tenant_ref
        WHERE p.auth_user_id = p_user_id
      ) r
    ), '[]'::jsonb)
  ) INTO v_tenant;

  SELECT jsonb_build_object(
    'evidence_events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', e.user_id,
        'id', e.id,
        'consent_event_id', e.consent_event_id,
        'thread_id', e.thread_id,
        'path_id', e.path_id,
        'subject_area', e.subject_area,
        'concept_key', e.concept_key,
        'concept', e.concept,
        'event_type', e.event_type,
        'outcome', e.outcome,
        'independence', e.independence,
        'independence_basis', e.independence_basis,
        'support_level', e.support_level,
        'assessment_key', e.assessment_key,
        'context_key', e.context_key,
        'attempt_key', e.attempt_key,
        'occurred_at', e.occurred_at,
        'source', e.source,
        'schema_version', e.schema_version,
        'evidence_note', e.evidence_note,
        'created_at', e.created_at
      ) ORDER BY e.occurred_at, e.id)
      FROM public.learning_evidence_events e
      WHERE e.user_id = p_user_id
    ), '[]'::jsonb),
    'consent_events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', c.user_id,
        'id', c.id,
        'event_sequence', c.event_sequence,
        'decision', c.decision,
        'purpose', c.purpose,
        'consent_policy_version', c.consent_policy_version,
        'notice_sha256', c.notice_sha256,
        'eligibility_policy_version', c.eligibility_policy_version,
        'eligibility_reference_id', c.eligibility_reference_id,
        'schema_version', c.schema_version,
        'created_at', c.created_at
      ) ORDER BY c.event_sequence, c.id)
      FROM public.learning_record_consent_events c
      WHERE c.user_id = p_user_id
    ), '[]'::jsonb),
    'assessment_sessions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', s.user_id,
        'id', s.id,
        'thread_id', s.thread_id,
        'assessment_id', s.assessment_id,
        'consent_event_id', s.consent_event_id,
        'subject_area', s.subject_area,
        'concept_key', s.concept_key,
        'concept', s.concept,
        'path_id', s.path_id,
        'support_seen', s.support_seen,
        'status', s.status,
        'issued_at', s.issued_at,
        'updated_at', s.updated_at,
        'answered_at', s.answered_at,
        'tutor_policy_version', s.tutor_policy_version,
        'tutor_policy_ref', s.tutor_policy_ref,
        'tutor_execution_ref', s.tutor_execution_ref
      ) ORDER BY s.issued_at, s.id)
      FROM public.learning_assessment_sessions s
      WHERE s.user_id = p_user_id
    ), '[]'::jsonb),
    'disclosure_events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', d.user_id,
        'event_id', d.event_id,
        'event_sequence', d.event_sequence,
        'tenant_ref', d.tenant_ref,
        'decision', d.decision,
        'purpose_id', d.purpose_id,
        'source_policy_ref', d.source_policy_ref,
        'policy_version', d.policy_version,
        'notice_sha256', d.notice_sha256,
        'created_at', d.created_at
      ) ORDER BY d.event_sequence, d.event_id)
      FROM private.learning_evidence_disclosure_events d
      WHERE d.user_id = p_user_id
    ), '[]'::jsonb),
    'identity_refs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', m.auth_user_id,
        'tenant_ref', m.tenant_ref,
        'purpose_id', m.purpose_id,
        'learner_ref', m.learner_ref,
        'key_version', m.key_version,
        'status', m.status,
        'created_at', m.created_at,
        'updated_at', m.updated_at
      ) ORDER BY m.created_at, m.mapping_ref)
      FROM private.learning_evidence_identity_refs m
      WHERE m.auth_user_id = p_user_id
    ), '[]'::jsonb),
    'tenant_projection_refs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', e.user_id,
        'projection_event_id', e.projection_event_id,
        'tenant_ref', e.tenant_ref,
        'source_event_id', e.source_event_id,
        'created_at', e.created_at
      ) ORDER BY e.created_at, e.projection_event_id)
      FROM private.learning_evidence_tenant_event_refs e
      WHERE e.user_id = p_user_id
    ), '[]'::jsonb),
    'tutor_policy_provenance', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'owner_user_id', p.user_id,
        'event_id', p.event_id,
        'policy_version', p.policy_version,
        'policy_ref', p.policy_ref,
        'execution_ref', p.execution_ref,
        'captured_at', p.captured_at
      ) ORDER BY p.captured_at, p.event_id)
      FROM private.learning_evidence_tutor_policy_provenance p
      WHERE p.user_id = p_user_id
    ), '[]'::jsonb)
  ) INTO v_learning;

  IF jsonb_array_length(v_tenant->'principals') > v_max_rows
    OR jsonb_array_length(v_tenant->'role_grants') > v_max_rows
    OR jsonb_array_length(v_tenant->'learner_relationships') > v_max_rows
    OR jsonb_array_length(v_learning->'evidence_events') > v_max_rows
    OR jsonb_array_length(v_learning->'consent_events') > v_max_rows
    OR jsonb_array_length(v_learning->'assessment_sessions') > v_max_rows
    OR jsonb_array_length(v_learning->'disclosure_events') > v_max_rows
    OR jsonb_array_length(v_learning->'identity_refs') > v_max_rows
    OR jsonb_array_length(v_learning->'tenant_projection_refs') > v_max_rows
    OR jsonb_array_length(v_learning->'tutor_policy_provenance') > v_max_rows THEN
    RAISE EXCEPTION 'GEA account export snapshot exceeds the per-collection row limit'
      USING ERRCODE = '54000';
  END IF;

  RETURN jsonb_build_object(
    'snapshot', v_base->'snapshot',
    'sources', (v_base->'sources') || jsonb_build_object(
      'saved_resource_metadata', jsonb_build_object('records', v_saved_resources),
      'tenant_relationships', v_tenant,
      'learning_evidence_and_consent', v_learning
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.account_export_snapshot_v2(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.account_export_snapshot_v2(uuid)
  TO service_role;

COMMENT ON FUNCTION public.account_export_snapshot_v2(uuid) IS
  'Owner-scoped stable account export snapshot including current GEA principal, tenant role, learner relationship, learning evidence, consent, assessment and disclosure sources. Excludes counterparty identity references, secrets, credential material and assessment lease tokens; 5,000 rows per collection.';
