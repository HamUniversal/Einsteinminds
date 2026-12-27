-- Read-only assertions for the production GEA migration candidate.
-- Run only against the disposable local Supabase database after migration replay.
DO $audit$
DECLARE
  v_name text;
  v_count bigint;
  v_table text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    'private.learning_principal_refs',
    'private.tenant_registry',
    'private.tenant_hierarchy_links',
    'private.tenant_role_grants',
    'private.learner_relationships',
    'private.tenant_authority_events',
    'private.tenant_authority_operators',
    'public.learning_evidence_events',
    'public.learning_record_consent_events',
    'public.learning_assessment_sessions',
    'private.learning_evidence_identity_refs',
    'private.learning_evidence_disclosure_events',
    'private.learning_evidence_domain_packs',
    'private.learning_evidence_competency_crosswalks',
    'private.learning_evidence_purpose_policy_mappings',
    'private.learning_evidence_tenant_event_refs',
    'private.learning_evidence_tutor_policy_provenance'
  ] LOOP
    IF to_regclass(v_name) IS NULL THEN
      RAISE EXCEPTION 'Production GEA migration candidate is missing required object %', v_name;
    END IF;
  END LOOP;

  IF has_schema_privilege('anon', 'private', 'USAGE')
     OR has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Client roles have private-schema usage';
  END IF;
  IF NOT has_schema_privilege('service_role', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'service_role is missing private-schema usage';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p')
      AND (
        (n.nspname = 'private' AND c.relname IN (
          'learning_principal_refs','tenant_registry','tenant_hierarchy_links',
          'tenant_role_grants','learner_relationships','tenant_authority_events',
          'tenant_authority_operators','learning_evidence_identity_refs',
          'learning_evidence_disclosure_events','learning_evidence_domain_packs',
          'learning_evidence_competency_crosswalks','learning_evidence_purpose_policy_mappings',
          'learning_evidence_tenant_event_refs','learning_evidence_tutor_policy_provenance'
        ))
        OR (n.nspname = 'public' AND c.relname IN (
          'learning_evidence_events','learning_record_consent_events','learning_assessment_sessions'
        ))
      )
      AND NOT c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'At least one production GEA table is missing RLS';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p')
      AND n.nspname = 'private'
      AND c.relname IN (
        'learning_principal_refs','tenant_registry','tenant_hierarchy_links',
        'tenant_role_grants','learner_relationships','tenant_authority_events',
        'tenant_authority_operators','learning_evidence_identity_refs',
        'learning_evidence_disclosure_events','learning_evidence_domain_packs',
        'learning_evidence_competency_crosswalks','learning_evidence_purpose_policy_mappings',
        'learning_evidence_tenant_event_refs','learning_evidence_tutor_policy_provenance'
      )
      AND (
        has_table_privilege('anon', c.oid, 'SELECT')
        OR has_table_privilege('anon', c.oid, 'INSERT')
        OR has_table_privilege('anon', c.oid, 'UPDATE')
        OR has_table_privilege('anon', c.oid, 'DELETE')
        OR has_table_privilege('authenticated', c.oid, 'SELECT')
        OR has_table_privilege('authenticated', c.oid, 'INSERT')
        OR has_table_privilege('authenticated', c.oid, 'UPDATE')
        OR has_table_privilege('authenticated', c.oid, 'DELETE')
      )
  ) THEN
    RAISE EXCEPTION 'A private GEA table grants a client role direct access';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.learning_evidence_events', 'SELECT')
     OR has_table_privilege('anon', 'public.learning_evidence_events', 'SELECT')
     OR has_table_privilege('anon', 'public.learning_evidence_events', 'INSERT')
     OR has_table_privilege('authenticated', 'public.learning_evidence_events', 'INSERT')
     OR has_table_privilege('authenticated', 'public.learning_evidence_events', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.learning_evidence_events', 'DELETE') THEN
    RAISE EXCEPTION 'Learner evidence client grant boundary is not read-own-only';
  END IF;

  IF has_table_privilege('anon', 'public.learning_record_consent_events', 'SELECT')
     OR has_table_privilege('authenticated', 'public.learning_record_consent_events', 'SELECT')
     OR has_table_privilege('anon', 'public.learning_record_consent_events', 'INSERT')
     OR has_table_privilege('authenticated', 'public.learning_record_consent_events', 'INSERT')
     OR has_table_privilege('anon', 'public.learning_assessment_sessions', 'SELECT')
     OR has_table_privilege('authenticated', 'public.learning_assessment_sessions', 'SELECT') THEN
    RAISE EXCEPTION 'Consent or assessment-session table is directly reachable by a client role';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'learning_evidence_events'
      AND cmd = 'SELECT'
      AND roles @> ARRAY['authenticated']::name[]
      AND coalesce(qual, '') ILIKE '%auth.uid()%'
      AND coalesce(qual, '') ILIKE '%user_id%'
  ) THEN
    RAISE EXCEPTION 'Own-user SELECT policy is missing from learning_evidence_events';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public','private')
      AND p.proname ~* '(tenant|learning|evidence|consent|disclosure)'
      AND (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
  ) THEN
    RAISE EXCEPTION 'A GEA domain RPC is executable by anon or authenticated';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public','private')
      AND p.proname ~* '(tenant|learning|evidence|consent|disclosure)'
      AND p.prosecdef
      AND coalesce(array_to_string(p.proconfig, ','), '') NOT ILIKE '%search_path=%'
  ) THEN
    RAISE EXCEPTION 'A GEA SECURITY DEFINER routine lacks an explicit search_path';
  END IF;

  IF to_regprocedure('public.provision_tenant_v1(uuid,text,text,text,text,uuid,text)') IS NULL
     OR to_regprocedure('public.verify_tenant_v1(uuid,text,text,text,text)') IS NULL
     OR to_regprocedure('public.authorize_tenant_capability_v1(uuid,text,text,text,text,text)') IS NULL
     OR to_regprocedure('public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)') IS NULL
     OR to_regprocedure('public.resolve_tenant_assigned_evidence_sources_v1(uuid,text,text,integer)') IS NULL THEN
    RAISE EXCEPTION 'A required GEA service RPC is missing';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.provision_tenant_v1(uuid,text,text,text,text,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.authorize_tenant_capability_v1(uuid,text,text,text,text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.resolve_tenant_assigned_evidence_sources_v1(uuid,text,text,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role is missing required GEA service RPC execution';
  END IF;

  IF to_regprocedure('public.account_export_snapshot_v2(uuid)') IS NULL
     OR has_function_privilege('anon', 'public.account_export_snapshot_v2(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.account_export_snapshot_v2(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.account_export_snapshot_v2(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'GEA account export snapshot must exist and be service-role-only';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='learning_evidence_events'
      AND column_name='consent_event_id'
  ) THEN
    RAISE EXCEPTION 'Consent-event provenance column is missing from learner evidence';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'private.learning_principal_refs',
    'private.tenant_registry',
    'private.tenant_hierarchy_links',
    'private.tenant_role_grants',
    'private.learner_relationships',
    'private.tenant_authority_events',
    'private.tenant_authority_operators',
    'public.learning_evidence_events',
    'public.learning_record_consent_events',
    'public.learning_assessment_sessions',
    'private.learning_evidence_identity_refs',
    'private.learning_evidence_disclosure_events',
    'private.learning_evidence_domain_packs',
    'private.learning_evidence_competency_crosswalks',
    'private.learning_evidence_purpose_policy_mappings',
    'private.learning_evidence_tenant_event_refs',
    'private.learning_evidence_tutor_policy_provenance'
  ] LOOP
    EXECUTE format('SELECT count(*) FROM %s', v_table) INTO v_count;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'Production GEA migration unexpectedly seeded rows in %: %', v_table, v_count;
    END IF;
  END LOOP;

  RAISE NOTICE 'R42_PRODUCTION_GEA_MIGRATION_PASS: 17 required tables, RLS, consent binding, private/client ACLs, service RPC grants, zero seeded records';
END;
$audit$;

SET ROLE service_role;
DO $snapshot_audit$
DECLARE
  v_snapshot jsonb;
  v_sources jsonb;
  v_user_id uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  v_collection text;
BEGIN
  v_snapshot := public.account_export_snapshot_v2(v_user_id);
  v_sources := v_snapshot->'sources';

  IF v_snapshot->'snapshot'->>'owner_subject' IS DISTINCT FROM v_user_id::text
    OR v_snapshot->'snapshot'->>'consistency' IS DISTINCT FROM 'postgres_stable_function_statement_snapshot'
    OR jsonb_typeof(v_sources->'saved_resource_metadata'->'records') IS DISTINCT FROM 'array'
    OR jsonb_typeof(v_sources->'tenant_relationships') <> 'object'
    OR jsonb_typeof(v_sources->'learning_evidence_and_consent') <> 'object' THEN
    RAISE EXCEPTION 'GEA export snapshot returned an invalid owner or snapshot envelope';
  END IF;

  FOREACH v_collection IN ARRAY ARRAY[
    'principals', 'role_grants', 'learner_relationships'
  ] LOOP
    IF jsonb_typeof(v_sources->'tenant_relationships'->v_collection) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'GEA export tenant collection % is missing or malformed', v_collection;
    END IF;
  END LOOP;

  FOREACH v_collection IN ARRAY ARRAY[
    'evidence_events', 'consent_events', 'assessment_sessions',
    'disclosure_events', 'identity_refs', 'tenant_projection_refs',
    'tutor_policy_provenance'
  ] LOOP
    IF jsonb_typeof(v_sources->'learning_evidence_and_consent'->v_collection) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'GEA export evidence collection % is missing or malformed', v_collection;
    END IF;
  END LOOP;
END;
$snapshot_audit$;
RESET ROLE;
