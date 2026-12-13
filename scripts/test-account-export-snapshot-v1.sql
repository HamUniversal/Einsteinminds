-- Account-export snapshot RPC: ACL, owner scope, redaction and overflow test.
-- This script runs only against the disposable local Supabase CI database.
BEGIN;

DO $test$
DECLARE
  v_function regprocedure := 'public.account_export_snapshot_v1(uuid)'::regprocedure;
  v_security_definer boolean;
  v_volatility "char";
  v_config text[];
  v_table text;
BEGIN
  IF has_function_privilege('anon', v_function, 'EXECUTE')
    OR has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'A browser role can execute account_export_snapshot_v1';
  END IF;
  IF NOT has_function_privilege('service_role', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot execute account_export_snapshot_v1';
  END IF;

  SELECT p.prosecdef, p.provolatile, p.proconfig
  INTO v_security_definer, v_volatility, v_config
  FROM pg_proc AS p WHERE p.oid = v_function;
  IF v_security_definer IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'The snapshot function must remain SECURITY INVOKER';
  END IF;
  IF v_volatility <> 's' THEN
    RAISE EXCEPTION 'The snapshot function must be STABLE';
  END IF;
  IF NOT (COALESCE(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'The snapshot function must pin an empty search_path';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
    WHERE p.oid = v_function AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC can execute the snapshot function';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'public.profiles', 'public.user_workspaces', 'public.user_entitlements',
    'public.paypal_subscriptions', 'public.institutional_access_requests',
    'public.provider_directory_submissions', 'public.resource_contribution_submissions',
    'public.resource_contribution_items', 'public.resource_contribution_audit',
    'private.ask_usage_daily'
  ]
  LOOP
    IF NOT has_table_privilege('service_role', v_table, 'SELECT') THEN
      RAISE EXCEPTION 'service_role lacks SELECT on %', v_table;
    END IF;
  END LOOP;
  IF has_schema_privilege('anon', 'private', 'USAGE')
    OR has_schema_privilege('authenticated', 'private', 'USAGE')
    OR has_table_privilege('anon', 'private.ask_usage_daily', 'SELECT')
    OR has_table_privilege('authenticated', 'private.ask_usage_daily', 'SELECT') THEN
    RAISE EXCEPTION 'A browser role can access the private Ask-usage table';
  END IF;
END
$test$;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'snapshot-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('b0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
   'snapshot-other@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

INSERT INTO public.profiles (id, display_name, created_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'Snapshot Owner', now()),
  ('b0000000-0000-4000-8000-000000000002', 'FOREIGN_PROFILE_SENTINEL', now());

INSERT INTO public.user_workspaces (user_id, state, created_at, updated_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', '{"notes":[{"body":"OWN_WORKSPACE"}]}'::jsonb, now(), now()),
  ('b0000000-0000-4000-8000-000000000002', '{"notes":[{"body":"FOREIGN_WORKSPACE_SENTINEL"}]}'::jsonb, now(), now());

INSERT INTO private.ask_usage_daily (user_id, usage_date, prompts_used, updated_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', '2026-12-12', 3, now()),
  ('a0000000-0000-4000-8000-000000000001', '2026-12-13', 7, now()),
  ('b0000000-0000-4000-8000-000000000002', '2026-12-13', 99, now());

INSERT INTO public.user_entitlements (
  user_id, plan_key, billing_cycle, status, starts_at, expires_at, source, note, updated_at, created_by
) VALUES (
  'a0000000-0000-4000-8000-000000000001', 'free', 'monthly', 'active',
  now(), NULL, 'synthetic', 'ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL', now(),
  'b0000000-0000-4000-8000-000000000002'
);

INSERT INTO public.paypal_subscriptions (
  id, user_id, paypal_subscription_id, paypal_plan_id, plan_key, status, payer_email,
  next_billing_time, last_payment_at, payment_status, cancel_requested_at, created_at, updated_at
) VALUES (
  '10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
  'provider-sub-own', 'plan-own', 'monthly', 'ACTIVE', 'own@example.invalid',
  NULL, NULL, NULL, NULL, now(), now()
), (
  '10000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002',
  'provider-sub-foreign', 'plan-foreign', 'yearly', 'ACTIVE', 'FOREIGN_PAYER_SENTINEL',
  NULL, NULL, NULL, NULL, now(), now()
);

INSERT INTO public.institutional_access_requests (
  id, user_id, organization_name, contact_email, contact_role, estimated_seats,
  message, consent_to_contact, status, created_at
) VALUES (
  '20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
  'Own School', 'own-school@example.invalid', 'learner', 10, 'Own request', true, 'submitted', now()
), (
  '20000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002',
  'FOREIGN_ORGANIZATION_SENTINEL', 'foreign@example.invalid', 'admin', 99,
  'FOREIGN_REQUEST_SENTINEL', true, 'submitted', now()
);

INSERT INTO public.provider_directory_submissions (
  id, owner_id, display_name, provider_type, website, biography, languages,
  subjects, learning_stages, status, note, reviewed_at, reviewed_by, created_at, updated_at
) VALUES (
  '30000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
  'Own Provider', 'educator', 'https://example.invalid', 'Own biography',
  ARRAY['English']::text[], ARRAY['Math']::text[], ARRAY['primary']::text[],
  'pending', 'own note', NULL, 'b0000000-0000-4000-8000-000000000002', now(), now()
);

INSERT INTO public.resource_contribution_submissions (
  id, contributor_id, name, status, records, record_count, note, reviewed_at, reviewed_by,
  created_at, updated_at
) VALUES (
  '40000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
  'Own contribution', 'pending', '[{"title":"Own record"}]'::jsonb, 1, 'own note',
  NULL, 'b0000000-0000-4000-8000-000000000002', now(), now()
), (
  '40000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002',
  'Foreign contribution', 'pending', '[{"title":"FOREIGN_CONTRIBUTION_SENTINEL"}]'::jsonb, 1,
  'foreign note', NULL, NULL, now(), now()
);

INSERT INTO public.resources (id, canonical_url, official_domain, name) VALUES
  ('50000000-0000-4000-8000-000000000001', 'https://resource-a.example.invalid', 'resource-a.example.invalid', 'Synthetic Resource A'),
  ('50000000-0000-4000-8000-000000000002', 'https://resource-b.example.invalid', 'resource-b.example.invalid', 'Synthetic Resource B');
INSERT INTO public.resource_categories (id, slug, name) VALUES
  ('60000000-0000-4000-8000-000000000001', 'synthetic-category-a', 'Synthetic Category A'),
  ('60000000-0000-4000-8000-000000000002', 'synthetic-category-b', 'Synthetic Category B');

INSERT INTO public.resource_contribution_items (
  submission_id, resource_id, category_id, created_resource, created_category_link, created_at
) VALUES (
  '40000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
  '60000000-0000-4000-8000-000000000001', true, true, now()
), (
  '40000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002',
  '60000000-0000-4000-8000-000000000002', true, true, now()
);

INSERT INTO public.resource_contribution_audit (
  submission_id, actor_id, action, note, affected_count, created_at
) VALUES (
  '40000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000002', 'submitted', 'REVIEWER_NOTE_SENTINEL', 1, now()
), (
  '40000000-0000-4000-8000-000000000002',
  NULL, 'accepted', 'FOREIGN_REVIEWER_SENTINEL', 1, now()
);

SET LOCAL ROLE service_role;

DO $test$
DECLARE
  v_snapshot jsonb;
  v_sources jsonb;
  v_text text;
BEGIN
  SELECT public.account_export_snapshot_v1(
    'a0000000-0000-4000-8000-000000000001'::uuid
  ) INTO v_snapshot;

  IF v_snapshot->'snapshot'->>'owner_subject' <> 'a0000000-0000-4000-8000-000000000001'
    OR v_snapshot->'snapshot'->>'consistency' <> 'postgres_stable_function_statement_snapshot'
    OR v_snapshot->'snapshot'->>'captured_at' IS NULL THEN
    RAISE EXCEPTION 'Snapshot identity or consistency receipt is invalid';
  END IF;

  v_sources := v_snapshot->'sources';
  IF jsonb_array_length(v_sources->'profile'->'records') <> 1
    OR v_sources->'profile'->'records'->0->>'display_name' <> 'Snapshot Owner' THEN
    RAISE EXCEPTION 'Profile owner filter failed';
  END IF;
  IF jsonb_array_length(v_sources->'cloud_workspace'->'records') <> 1
    OR v_sources->'cloud_workspace'->'records'->0->'state'->'notes'->0->>'body' <> 'OWN_WORKSPACE' THEN
    RAISE EXCEPTION 'Workspace owner filter failed';
  END IF;
  IF jsonb_array_length(v_sources->'ask_usage'->'records') <> 2
    OR jsonb_array_length(v_sources->'paypal_subscription_metadata'->'records') <> 1
    OR jsonb_array_length(v_sources->'institutional_access_request'->'records') <> 1
    OR jsonb_array_length(v_sources->'provider_directory_submission'->'records') <> 1 THEN
    RAISE EXCEPTION 'A direct-owner source filter failed';
  END IF;
  IF jsonb_array_length(v_sources->'resource_contribution_submission'->'submissions') <> 1
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'items') <> 1
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'audit') <> 1 THEN
    RAISE EXCEPTION 'Contribution parent/child owner filters failed';
  END IF;

  IF (v_sources->'resource_contribution_submission'->'audit'->0) ? 'actor_id'
    OR (v_sources->'resource_contribution_submission'->'audit'->0) ? 'note'
    OR (v_sources->'provider_directory_submission'->'records'->0) ? 'reviewed_by'
    OR (v_sources->'entitlements'->'records'->0) ? 'created_by'\n    OR (v_sources->'entitlements'->'records'->0) ? 'note' THEN
    RAISE EXCEPTION 'Third-party identity or free-form audit notes were returned';
  END IF;

  v_text := v_snapshot::text;
  IF v_text LIKE '%FOREIGN_%_SENTINEL%'
    OR v_text LIKE '%REVIEWER_NOTE_SENTINEL%'\n    OR v_text LIKE '%ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL%' THEN
    RAISE EXCEPTION 'Foreign or reviewer content leaked into the snapshot';
  END IF;
END
$test$;

-- Add overflow fixtures as the database owner. service_role remains SELECT-only.
RESET ROLE;

-- More than 5,000 rows must abort the entire snapshot, not return a truncated array.
INSERT INTO private.ask_usage_daily (user_id, usage_date, prompts_used, updated_at)
SELECT 'a0000000-0000-4000-8000-000000000001'::uuid,
       DATE '2000-01-01' + sequence_number, 1, now()
FROM generate_series(1, 5001) AS sequence_number;

SET LOCAL ROLE service_role;

DO $test$
BEGIN
  BEGIN
    PERFORM public.account_export_snapshot_v1(
      'a0000000-0000-4000-8000-000000000001'::uuid
    );
    RAISE EXCEPTION 'The snapshot accepted more than 5,000 Ask-usage rows';
  EXCEPTION WHEN SQLSTATE '54000' THEN
    NULL;
  END;
END
$test$;

RESET ROLE;
ROLLBACK;

SELECT 'PASS: one STABLE server-only snapshot returns only owner-scoped rows, redacts third-party fields and fails closed on collection overflow.' AS result;
