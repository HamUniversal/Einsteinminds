-- Validate disposable CI fixtures against the observed production source-table
-- constraints, indexes, RLS policies and browser/service-role boundaries.
-- The two referenced catalogue parent tables are explicitly key-only CI stubs.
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
  v_missing text[];
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'public.institutional_access_requests',
    'public.provider_directory_submissions',
    'public.resource_contribution_submissions',
    'public.resource_contribution_items',
    'public.resource_contribution_audit',
    'public.resources',
    'public.resource_categories'
  ]
  LOOP
    SELECT c.relrowsecurity INTO v_rls
    FROM pg_class c
    WHERE c.oid = to_regclass(v_table);
    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'RLS must be enabled on %', v_table;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'institutional_access_requests';
  IF v_policy_count <> 2 THEN
    RAISE EXCEPTION 'Institutional access requests must have exactly two owner policies';
  END IF;

  SELECT qual, with_check INTO v_policy_qual, v_policy_check
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'institutional_access_requests'
    AND policyname = 'Users can read their own institutional requests'
    AND cmd = 'SELECT';
  IF v_policy_qual IS NULL
    OR v_policy_qual NOT ILIKE '%auth.uid%'
    OR v_policy_qual NOT ILIKE '%user_id%' THEN
    RAISE EXCEPTION 'Institutional request SELECT policy is not owner-scoped';
  END IF;

  SELECT qual, with_check INTO v_policy_qual, v_policy_check
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'institutional_access_requests'
    AND policyname = 'Users can submit their own institutional requests'
    AND cmd = 'INSERT';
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
    WHERE schemaname = 'public' AND tablename = v_table;
    IF v_policy_count <> 0 THEN
      RAISE EXCEPTION 'Unexpected browser policy was added to public.%', v_table;
    END IF;
    IF has_table_privilege('anon', 'public.' || v_table, 'SELECT')
      OR has_table_privilege('anon', 'public.' || v_table, 'INSERT')
      OR has_table_privilege('authenticated', 'public.' || v_table, 'SELECT')
      OR has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
      OR has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
      OR has_table_privilege('authenticated', 'public.' || v_table, 'DELETE') THEN
      RAISE EXCEPTION 'Browser role has unexpected table privileges on public.%', v_table;
    END IF;
    IF NOT has_table_privilege('service_role', 'public.' || v_table, 'SELECT') THEN
      RAISE EXCEPTION 'service_role must retain SELECT on public.%', v_table;
    END IF;
  END LOOP;

  IF has_table_privilege('anon', 'public.institutional_access_requests', 'SELECT')
    OR has_table_privilege('anon', 'public.institutional_access_requests', 'INSERT')
    OR NOT has_table_privilege('authenticated', 'public.institutional_access_requests', 'SELECT')
    OR NOT has_table_privilege('authenticated', 'public.institutional_access_requests', 'INSERT')
    OR has_table_privilege('authenticated', 'public.institutional_access_requests', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.institutional_access_requests', 'DELETE')
    OR NOT has_table_privilege('service_role', 'public.institutional_access_requests', 'SELECT') THEN
    RAISE EXCEPTION 'Institutional request grants do not match the observed production boundary';
  END IF;

  FOREACH v_constraint IN ARRAY ARRAY[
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
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = v_constraint) THEN
      RAISE EXCEPTION 'Missing production-derived constraint %', v_constraint;
    END IF;
  END LOOP;

  FOREACH v_constraint IN ARRAY ARRAY[
    'institutional_access_requests_user_created_idx',
    'resource_contribution_submissions_contributor_created_idx',
    'resource_contribution_submissions_status_created_idx'
  ]
  LOOP
    IF to_regclass('public.' || v_constraint) IS NULL THEN
      RAISE EXCEPTION 'Missing production-derived index %', v_constraint;
    END IF;
  END LOOP;

  -- The browser-facing provider and contribution tables must not gain a
  -- direct contributor column on the two child tables.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('resource_contribution_items', 'resource_contribution_audit')
      AND column_name = 'contributor_id'
  ) THEN
    RAISE EXCEPTION 'Contribution child tables must not invent contributor_id';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_column_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.provider_directory_submissions'::regclass
    AND a.attname = 'languages' AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_column_type <> 'text[]' THEN
    RAISE EXCEPTION 'Provider languages must preserve production text[] type';
  END IF;

  SELECT a.attidentity INTO v_identity
  FROM pg_attribute a
  WHERE a.attrelid = 'public.resource_contribution_audit'::regclass
    AND a.attname = 'id' AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_identity <> 'a' THEN
    RAISE EXCEPTION 'Contribution audit id must remain GENERATED ALWAYS AS IDENTITY';
  END IF;

  SELECT pg_get_constraintdef(oid, true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid = 'public.resource_contribution_items'::regclass
    AND conname = 'resource_contribution_items_resource_id_fkey';
  IF v_definition NOT ILIKE '%REFERENCES resources(id) ON DELETE CASCADE%' THEN
    RAISE EXCEPTION 'Contribution item resource FK must retain ON DELETE CASCADE';
  END IF;
  SELECT pg_get_constraintdef(oid, true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid = 'public.resource_contribution_items'::regclass
    AND conname = 'resource_contribution_items_category_id_fkey';
  IF v_definition NOT ILIKE '%REFERENCES resource_categories(id) ON DELETE CASCADE%' THEN
    RAISE EXCEPTION 'Contribution item category FK must retain ON DELETE CASCADE';
  END IF;
  SELECT pg_get_constraintdef(oid, true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid = 'public.resource_contribution_audit'::regclass
    AND conname = 'resource_contribution_audit_submission_id_fkey';
  IF v_definition NOT ILIKE '%REFERENCES resource_contribution_submissions(id) ON DELETE SET NULL%' THEN
    RAISE EXCEPTION 'Contribution audit submission FK must retain ON DELETE SET NULL';
  END IF;
  SELECT pg_get_constraintdef(oid, true) INTO v_definition
  FROM pg_constraint
  WHERE conrelid = 'public.resource_contribution_submissions'::regclass
    AND conname = 'resource_contribution_submissions_reviewed_by_fkey';
  IF v_definition NOT ILIKE '%REFERENCES auth.users(id) ON DELETE SET NULL%' THEN
    RAISE EXCEPTION 'Contribution reviewer FK must retain ON DELETE SET NULL';
  END IF;

  -- The resource and category tables are intentionally minimal, local-only
  -- FK targets. They are not a production catalogue schema snapshot.
  IF obj_description('public.resources'::regclass, 'pg_class') NOT LIKE 'CI-only minimal FK target%'
    OR obj_description('public.resource_categories'::regclass, 'pg_class') NOT LIKE 'CI-only minimal FK target%' THEN
    RAISE EXCEPTION 'Catalogue parent fixtures must remain explicitly marked CI-only';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema='public' AND table_name='resources') <> 1
    OR (SELECT count(*) FROM information_schema.columns
      WHERE table_schema='public' AND table_name='resource_categories') <> 1 THEN
    RAISE EXCEPTION 'Do not mistake key-only catalogue fixtures for production schema parity';
  END IF;
END
$test$;

ROLLBACK;

SELECT 'PASS: production-derived export-source constraints, indexes, RLS policies, grants and FK delete actions validated against isolated CI fixtures.' AS result;
