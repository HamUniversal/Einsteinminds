-- Validate disposable CI objects against the observed production account-export
-- source and catalogue dependency definitions. No table rows are read here.
BEGIN;

DO $test$
DECLARE
  v_table text;
  v_rls boolean;
  v_policy_count integer;
  v_policy_qual text;
  v_policy_check text;
  v_constraint text;
  v_definition text;
  v_column_type text;
  v_identity "char";
  v_generated "char";
  v_expected_columns text[];
  v_actual_count integer;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'public.resources',
    'public.resource_categories',
    'public.institutional_access_requests',
    'public.provider_directory_submissions',
    'public.resource_contribution_submissions',
    'public.resource_contribution_items',
    'public.resource_contribution_audit'
  ]
  LOOP
    SELECT c.relrowsecurity INTO v_rls
    FROM pg_class c
    WHERE c.oid = to_regclass(v_table);
    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'RLS must be enabled on %', v_table;
    END IF;
  END LOOP;

  -- resources and resource_categories must be full source-schema dependencies,
  -- not the prior one-column FK stubs.
  v_expected_columns := ARRAY[
    'id','canonical_url','official_domain','name','resource_type',
    'directory_description','provider_introduction','intro_status',
    'intro_source_url','intro_language','intro_retrieved_at','original_language',
    'supported_languages','country_or_region','cost_model','pricing_url',
    'accessibility_metadata','licensing_metadata','privacy_url','evidence_status',
    'source_status','editorial_status','learning_stages','learning_stage_evidence_url',
    'learning_stage_reviewed_at','is_published','first_seen_at','last_checked_at',
    'last_successful_link_check','created_at','updated_at','search_document'
  ];
  SELECT count(*) INTO v_actual_count
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='resources';
  IF v_actual_count <> cardinality(v_expected_columns)
    OR EXISTS (
      SELECT 1 FROM unnest(v_expected_columns) AS expected(column_name)
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns actual
        WHERE actual.table_schema='public'
          AND actual.table_name='resources'
          AND actual.column_name=expected.column_name
      )
    ) THEN
    RAISE EXCEPTION 'resources columns do not match the observed 32-column production shape';
  END IF;

  v_expected_columns := ARRAY[
    'id','slug','name','description','sort_order','is_active','created_at','updated_at'
  ];
  SELECT count(*) INTO v_actual_count
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='resource_categories';
  IF v_actual_count <> cardinality(v_expected_columns)
    OR EXISTS (
      SELECT 1 FROM unnest(v_expected_columns) AS expected(column_name)
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns actual
        WHERE actual.table_schema='public'
          AND actual.table_name='resource_categories'
          AND actual.column_name=expected.column_name
      )
    ) THEN
    RAISE EXCEPTION 'resource_categories columns do not match the observed 8-column production shape';
  END IF;

  SELECT format_type(a.atttypid,a.atttypmod),a.attgenerated
  INTO v_column_type,v_generated
  FROM pg_attribute a
  WHERE a.attrelid='public.resources'::regclass
    AND a.attname='search_document' AND a.attnum>0 AND NOT a.attisdropped;
  IF v_column_type <> 'tsvector' OR v_generated <> 's' THEN
    RAISE EXCEPTION 'resources.search_document must be a stored generated tsvector';
  END IF;

  SELECT format_type(a.atttypid,a.atttypmod) INTO v_column_type
  FROM pg_attribute a
  WHERE a.attrelid='public.resources'::regclass
    AND a.attname='supported_languages' AND a.attnum>0 AND NOT a.attisdropped;
  IF v_column_type <> 'text[]' THEN
    RAISE EXCEPTION 'resources.supported_languages must be text[]';
  END IF;

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='resources';
  IF v_policy_count <> 4 THEN
    RAISE EXCEPTION 'resources must have four production catalogue policies';
  END IF;
  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='resource_categories';
  IF v_policy_count <> 4 THEN
    RAISE EXCEPTION 'resource_categories must have four production catalogue policies';
  END IF;

  SELECT qual INTO v_policy_qual
  FROM pg_policies
  WHERE schemaname='public' AND tablename='resources'
    AND policyname='Public and catalog admins read resources' AND cmd='SELECT';
  IF v_policy_qual IS NULL
    OR v_policy_qual NOT ILIKE '%is_published%'
    OR v_policy_qual NOT ILIKE '%app_metadata%'
    OR v_policy_qual NOT ILIKE '%catalogue_editor%' THEN
    RAISE EXCEPTION 'resources SELECT policy must expose published rows and catalogue-admin rows only';
  END IF;

  SELECT qual INTO v_policy_qual
  FROM pg_policies
  WHERE schemaname='public' AND tablename='resource_categories'
    AND policyname='Public can read active resource categories' AND cmd='SELECT';
  IF v_policy_qual IS DISTINCT FROM 'is_active' THEN
    RAISE EXCEPTION 'resource_categories SELECT policy must restrict public reads to active categories';
  END IF;

  FOREACH v_table IN ARRAY ARRAY['resources','resource_categories']
  LOOP
    IF NOT has_table_privilege('anon','public.'||v_table,'SELECT')
      OR has_table_privilege('anon','public.'||v_table,'INSERT')
      OR has_table_privilege('anon','public.'||v_table,'UPDATE')
      OR has_table_privilege('anon','public.'||v_table,'DELETE')
      OR NOT has_table_privilege('authenticated','public.'||v_table,'SELECT')
      OR NOT has_table_privilege('authenticated','public.'||v_table,'INSERT')
      OR NOT has_table_privilege('authenticated','public.'||v_table,'UPDATE')
      OR NOT has_table_privilege('authenticated','public.'||v_table,'DELETE')
      OR NOT has_table_privilege('service_role','public.'||v_table,'SELECT')
      OR NOT has_table_privilege('service_role','public.'||v_table,'INSERT')
      OR NOT has_table_privilege('service_role','public.'||v_table,'UPDATE')
      OR NOT has_table_privilege('service_role','public.'||v_table,'DELETE') THEN
      RAISE EXCEPTION 'Catalogue table grants do not match the observed production boundary for %',v_table;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='institutional_access_requests';
  IF v_policy_count <> 2 THEN
    RAISE EXCEPTION 'Institutional access requests must have exactly two owner policies';
  END IF;

  SELECT qual INTO v_policy_qual
  FROM pg_policies
  WHERE schemaname='public' AND tablename='institutional_access_requests'
    AND policyname='Users can read their own institutional requests'
    AND cmd='SELECT';
  IF v_policy_qual IS NULL
    OR v_policy_qual NOT ILIKE '%auth.uid%'
    OR v_policy_qual NOT ILIKE '%user_id%' THEN
    RAISE EXCEPTION 'Institutional request SELECT policy is not owner-scoped';
  END IF;

  SELECT with_check INTO v_policy_check
  FROM pg_policies
  WHERE schemaname='public' AND tablename='institutional_access_requests'
    AND policyname='Users can submit their own institutional requests'
    AND cmd='INSERT';
  IF v_policy_check IS NULL
    OR v_policy_check NOT ILIKE '%auth.uid%'
    OR v_policy_check NOT ILIKE '%user_id%'
    OR v_policy_check NOT ILIKE '%consent_to_contact%' THEN
    RAISE EXCEPTION 'Institutional request INSERT policy must bind owner and consent';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'provider_directory_submissions',
    'resource_contribution_submissions',
    'resource_contribution_items',
    'resource_contribution_audit'
  ]
  LOOP
    SELECT count(*) INTO v_policy_count
    FROM pg_policies
    WHERE schemaname='public' AND tablename=v_table;
    IF v_policy_count <> 0 THEN
      RAISE EXCEPTION 'Unexpected browser policy was added to public.%',v_table;
    END IF;
    IF has_table_privilege('anon','public.'||v_table,'SELECT')
      OR has_table_privilege('anon','public.'||v_table,'INSERT')
      OR has_table_privilege('authenticated','public.'||v_table,'SELECT')
      OR has_table_privilege('authenticated','public.'||v_table,'INSERT')
      OR has_table_privilege('authenticated','public.'||v_table,'UPDATE')
      OR has_table_privilege('authenticated','public.'||v_table,'DELETE')
      OR NOT has_table_privilege('service_role','public.'||v_table,'SELECT')
      OR NOT has_table_privilege('service_role','public.'||v_table,'INSERT')
      OR NOT has_table_privilege('service_role','public.'||v_table,'UPDATE')
      OR NOT has_table_privilege('service_role','public.'||v_table,'DELETE') THEN
      RAISE EXCEPTION 'Provider/contribution source grants do not match server-only production boundary for public.%',v_table;
    END IF;
  END LOOP;

  IF NOT has_sequence_privilege('service_role','public.resource_contribution_audit_id_seq','USAGE')
    OR NOT has_sequence_privilege('service_role','public.resource_contribution_audit_id_seq','SELECT')
    OR NOT has_sequence_privilege('service_role','public.resource_contribution_audit_id_seq','UPDATE')
    OR has_sequence_privilege('authenticated','public.resource_contribution_audit_id_seq','USAGE')
    OR has_sequence_privilege('anon','public.resource_contribution_audit_id_seq','USAGE') THEN
    RAISE EXCEPTION 'Audit identity sequence grants do not match the observed production boundary';
  END IF;

  IF has_table_privilege('anon','public.institutional_access_requests','SELECT')
    OR has_table_privilege('anon','public.institutional_access_requests','INSERT')
    OR NOT has_table_privilege('authenticated','public.institutional_access_requests','SELECT')
    OR NOT has_table_privilege('authenticated','public.institutional_access_requests','INSERT')
    OR has_table_privilege('authenticated','public.institutional_access_requests','UPDATE')
    OR has_table_privilege('authenticated','public.institutional_access_requests','DELETE')
    OR NOT has_table_privilege('service_role','public.institutional_access_requests','SELECT')
    OR NOT has_table_privilege('service_role','public.institutional_access_requests','INSERT') THEN
    RAISE EXCEPTION 'Institutional request grants do not match the observed production boundary';
  END IF;

  FOREACH v_constraint IN ARRAY ARRAY[
    'resource_categories_pkey',
    'resource_categories_slug_check',
    'resource_categories_slug_key',
    'resources_pkey',
    'resources_canonical_url_check',
    'resources_canonical_url_key',
    'resources_cost_model_check',
    'resources_editorial_status_check',
    'resources_evidence_status_check',
    'resources_intro_status_check',
    'resources_learning_stages_valid',
    'resources_resource_type_check',
    'resources_source_status_check',
    'institutional_access_requests_consent_to_contact_check',
    'institutional_access_requests_contact_email_check',
    'institutional_access_requests_contact_role_check',
    'institutional_access_requests_estimated_seats_check',
    'institutional_access_requests_message_check',
    'institutional_access_requests_organization_name_check',
    'institutional_access_requests_pkey',
    'institutional_access_requests_status_check',
    'institutional_access_requests_user_id_fkey',
    'provider_directory_submissions_biography_check',
    'provider_directory_submissions_display_name_check',
    'provider_directory_submissions_owner_id_fkey',
    'provider_directory_submissions_pkey',
    'provider_directory_submissions_provider_type_check',
    'provider_directory_submissions_reviewed_by_fkey',
    'provider_directory_submissions_status_check',
    'provider_directory_submissions_website_check',
    'resource_contribution_submissions_contributor_id_fkey',
    'resource_contribution_submissions_name_check',
    'resource_contribution_submissions_pkey',
    'resource_contribution_submissions_record_count_check',
    'resource_contribution_submissions_records_check',
    'resource_contribution_submissions_reviewed_by_fkey',
    'resource_contribution_submissions_status_check',
    'resource_contribution_items_category_id_fkey',
    'resource_contribution_items_pkey',
    'resource_contribution_items_resource_id_fkey',
    'resource_contribution_items_submission_id_fkey',
    'resource_contribution_audit_action_check',
    'resource_contribution_audit_actor_id_fkey',
    'resource_contribution_audit_affected_count_check',
    'resource_contribution_audit_pkey',
    'resource_contribution_audit_submission_id_fkey'
  ]
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname=v_constraint) THEN
      RAISE EXCEPTION 'Missing production-derived constraint %',v_constraint;
    END IF;
  END LOOP;

  FOREACH v_constraint IN ARRAY ARRAY[
    'resources_domain_idx',
    'resources_learning_stages_gin',
    'resources_published_idx',
    'resources_search_gin',
    'institutional_access_requests_user_created_idx',
    'resource_contribution_submissions_contributor_created_idx',
    'resource_contribution_submissions_status_created_idx'
  ]
  LOOP
    IF to_regclass('public.'||v_constraint) IS NULL THEN
      RAISE EXCEPTION 'Missing production-derived index %',v_constraint;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public'
      AND table_name IN ('resource_contribution_items','resource_contribution_audit')
      AND column_name='contributor_id'
  ) THEN
    RAISE EXCEPTION 'Contribution child tables must not invent contributor_id';
  END IF;

  SELECT format_type(a.atttypid,a.atttypmod) INTO v_column_type
  FROM pg_attribute a
  WHERE a.attrelid='public.provider_directory_submissions'::regclass
    AND a.attname='languages' AND a.attnum>0 AND NOT a.attisdropped;
  IF v_column_type <> 'text[]' THEN
    RAISE EXCEPTION 'Provider languages must preserve production text[] type';
  END IF;

  SELECT a.attidentity INTO v_identity
  FROM pg_attribute a
  WHERE a.attrelid='public.resource_contribution_audit'::regclass
    AND a.attname='id' AND a.attnum>0 AND NOT a.attisdropped;
  IF v_identity <> 'a' THEN
    RAISE EXCEPTION 'Contribution audit id must remain GENERATED ALWAYS AS IDENTITY';
  END IF;

  SELECT pg_get_constraintdef(oid,true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid='public.resource_contribution_items'::regclass
    AND conname='resource_contribution_items_resource_id_fkey';
  IF v_definition NOT ILIKE '%REFERENCES resources(id) ON DELETE CASCADE%' THEN
    RAISE EXCEPTION 'Contribution item resource FK must retain ON DELETE CASCADE';
  END IF;
  SELECT pg_get_constraintdef(oid,true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid='public.resource_contribution_items'::regclass
    AND conname='resource_contribution_items_category_id_fkey';
  IF v_definition NOT ILIKE '%REFERENCES resource_categories(id) ON DELETE CASCADE%' THEN
    RAISE EXCEPTION 'Contribution item category FK must retain ON DELETE CASCADE';
  END IF;
  SELECT pg_get_constraintdef(oid,true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid='public.resource_contribution_audit'::regclass
    AND conname='resource_contribution_audit_submission_id_fkey';
  IF v_definition NOT ILIKE '%REFERENCES resource_contribution_submissions(id) ON DELETE SET NULL%' THEN
    RAISE EXCEPTION 'Contribution audit submission FK must retain ON DELETE SET NULL';
  END IF;
  SELECT pg_get_constraintdef(oid,true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid='public.resource_contribution_submissions'::regclass
    AND conname='resource_contribution_submissions_reviewed_by_fkey';
  IF v_definition NOT ILIKE '%REFERENCES auth.users(id) ON DELETE SET NULL%' THEN
    RAISE EXCEPTION 'Contribution reviewer FK must retain ON DELETE SET NULL';
  END IF;
END
$test$;

ROLLBACK;

SELECT 'PASS: production-derived export source and catalogue dependency columns, constraints, indexes, RLS policies, grants and FK delete actions validated against isolated CI migrations.' AS result;
