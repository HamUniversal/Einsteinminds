-- Read-only assertions against the disposable clean-room Supabase database.
DO $audit$
DECLARE
  v_count bigint;
  v_object text;
BEGIN
  SELECT count(*)
    INTO v_count
  FROM supabase_migrations.schema_migrations
  WHERE version ~ '^[0-9]{14}$';

  IF v_count <> 52 THEN
    RAISE EXCEPTION 'Expected 52 applied staging migrations, found %', v_count;
  END IF;

  FOREACH v_object IN ARRAY ARRAY[
    'private.tenant_registry',
    'private.tenant_authority_operators',
    'private.tenant_role_grants',
    'public.learning_evidence_events',
    'public.learning_record_consent_events',
    'private.learning_evidence_disclosure_events',
    'private.account_closure_operations',
    'private.account_closure_outbox',
    'private.account_closure_execution_evidence',
    'private.account_closure_completion_receipts',
    'private.account_closure_tombstone_sidecars',
    'private.account_restore_replay_targets',
    'private.account_restore_release_checks'
  ] LOOP
    IF to_regclass(v_object) IS NULL THEN
      RAISE EXCEPTION 'Required replay object is missing: %', v_object;
    END IF;
  END LOOP;

  IF has_schema_privilege('anon', 'private', 'USAGE')
    OR has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Client roles unexpectedly have private-schema usage';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p')
      AND n.nspname IN ('public','private')
      AND NOT c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'At least one application table is missing row-level security';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p')
      AND n.nspname = 'private'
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
    RAISE EXCEPTION 'A private table grants a client role direct privileges';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public','private')
      AND p.proname ~* '(tenant|evidence|account_export|account_closure|account_restore|tombstone)'
      AND (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
  ) THEN
    RAISE EXCEPTION 'A GEA privileged routine is executable by a client role';
  END IF;

  FOREACH v_object IN ARRAY ARRAY[
    'private.tenant_registry',
    'private.tenant_authority_operators',
    'private.tenant_role_grants',
    'public.learning_evidence_events',
    'public.learning_record_consent_events',
    'private.learning_evidence_disclosure_events',
    'private.account_closure_operations',
    'private.account_closure_outbox',
    'private.account_closure_execution_evidence',
    'private.account_closure_completion_receipts',
    'private.account_closure_tombstone_sidecars',
    'private.account_restore_replay_targets',
    'private.account_restore_release_checks'
  ] LOOP
    EXECUTE format('SELECT count(*) FROM %s', v_object) INTO v_count;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'Clean-room replay created non-synthetic operational rows in %: %', v_object, v_count;
    END IF;
  END LOOP;

  RAISE NOTICE 'R42_CLEAN_ROOM_REPLAY_PASS: 52 ordered migrations, core objects present, RLS and private ACL checks passed, no tenant/learner/closure/restore records seeded';
END;
$audit$;
