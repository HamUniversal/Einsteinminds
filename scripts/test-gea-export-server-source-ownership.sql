-- Synthetic two-owner account_export_snapshot_v2 ownership test.
-- Run only against a disposable/local or isolated Acceptance database.
-- All fixture writes are rolled back; no production account is used.
DO $gea_export_server_sources$
DECLARE
  owner_a uuid := '10000000-0000-4000-8000-0000000000a1';
  owner_b uuid := '10000000-0000-4000-8000-0000000000b2';
  resource_a uuid := '20000000-0000-4000-8000-0000000000a1';
  resource_b uuid := '20000000-0000-4000-8000-0000000000b2';
  category_a uuid := '25000000-0000-4000-8000-0000000000a1';
  category_b uuid := '25000000-0000-4000-8000-0000000000b2';
  submission_a uuid := '30000000-0000-4000-8000-0000000000a1';
  submission_b uuid := '30000000-0000-4000-8000-0000000000b2';
  snap_a jsonb;
  snap_b jsonb;
  src_a jsonb;
  src_b jsonb;
BEGIN
  BEGIN
    IF EXISTS (SELECT 1 FROM auth.users WHERE id IN (owner_a, owner_b))
      OR EXISTS (SELECT 1 FROM public.profiles WHERE id IN (owner_a, owner_b))
      OR EXISTS (SELECT 1 FROM public.user_workspaces WHERE user_id IN (owner_a, owner_b))
      OR EXISTS (SELECT 1 FROM public.resources WHERE id IN (resource_a, resource_b))
      OR EXISTS (
        SELECT 1 FROM public.resource_categories
        WHERE id IN (category_a, category_b)
          OR slug IN ('gea-export-owner-a-fixture','gea-export-owner-b-fixture')
      )
      OR EXISTS (SELECT 1 FROM public.resource_contribution_submissions WHERE id IN (submission_a, submission_b)) THEN
      RAISE EXCEPTION 'Reserved synthetic export fixture identifiers already exist; refusing to continue.';
    END IF;

    INSERT INTO auth.users (
      id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      is_super_admin, is_sso_user, is_anonymous
    ) VALUES
      (owner_a, 'authenticated', 'authenticated', 'gea-export-owner-a@example.invalid', '', now(),
       '{"provider":"email","providers":["email"]}'::jsonb, '{"fixture":"gea-export-a"}'::jsonb, now(), now(), false, false, false),
      (owner_b, 'authenticated', 'authenticated', 'gea-export-owner-b@example.invalid', '', now(),
       '{"provider":"email","providers":["email"]}'::jsonb, '{"fixture":"gea-export-b"}'::jsonb, now(), now(), false, false, false);

    INSERT INTO public.profiles (id, display_name) VALUES
      (owner_a, 'SYNTHETIC_OWNER_A_PROFILE'),
      (owner_b, 'SYNTHETIC_OWNER_B_PROFILE');
    INSERT INTO public.resource_categories (id, slug, name) VALUES
      (category_a, 'gea-export-owner-a-fixture', 'SYNTHETIC_OWNER_A_CATEGORY'),
      (category_b, 'gea-export-owner-b-fixture', 'SYNTHETIC_OWNER_B_CATEGORY');
    INSERT INTO public.resources (id, canonical_url, official_domain, name) VALUES
      (resource_a, 'https://owner-a.example.invalid/resource', 'owner-a.example.invalid', 'SYNTHETIC_OWNER_A_RESOURCE'),
      (resource_b, 'https://owner-b.example.invalid/resource', 'owner-b.example.invalid', 'SYNTHETIC_OWNER_B_RESOURCE');
    INSERT INTO public.user_workspaces (user_id, state) VALUES
      (owner_a, jsonb_build_object('user', jsonb_build_object('saved', jsonb_build_array(resource_a::text)), 'classic_export_fixture', 'OWNER_A')),
      (owner_b, jsonb_build_object('user', jsonb_build_object('saved', jsonb_build_array(resource_b::text)), 'classic_export_fixture', 'OWNER_B'));
    INSERT INTO private.ask_usage_daily (user_id, usage_date, prompts_used) VALUES
      (owner_a, DATE '2027-01-01', 11),
      (owner_b, DATE '2027-01-01', 22);
    INSERT INTO public.user_entitlements (user_id, plan_key, billing_cycle, status, source) VALUES
      (owner_a, 'free', 'monthly', 'active', 'admin_grant'),
      (owner_b, 'pro', 'monthly', 'active', 'admin_grant');
    INSERT INTO public.paypal_subscriptions (
      user_id, paypal_subscription_id, paypal_plan_id, plan_key, status
    ) VALUES
      (owner_a, 'SYNTHETIC_OWNER_A_SUBSCRIPTION', 'SYNTHETIC_PLAN_A', 'monthly', 'APPROVAL_PENDING'),
      (owner_b, 'SYNTHETIC_OWNER_B_SUBSCRIPTION', 'SYNTHETIC_PLAN_B', 'yearly', 'APPROVAL_PENDING');
    INSERT INTO public.institutional_access_requests (
      user_id, organization_name, contact_email, contact_role, message, consent_to_contact
    ) VALUES
      (owner_a, 'SYNTHETIC_OWNER_A_INSTITUTION', 'owner-a@example.invalid', 'tester', 'OWNER_A_MARKER', true),
      (owner_b, 'SYNTHETIC_OWNER_B_INSTITUTION', 'owner-b@example.invalid', 'tester', 'OWNER_B_MARKER', true);
    INSERT INTO public.provider_directory_submissions (
      owner_id, display_name, provider_type, biography
    ) VALUES
      (owner_a, 'SYNTHETIC_OWNER_A_PROVIDER', 'educator', 'OWNER_A_MARKER'),
      (owner_b, 'SYNTHETIC_OWNER_B_PROVIDER', 'educator', 'OWNER_B_MARKER');
    INSERT INTO public.resource_contribution_submissions (
      id, contributor_id, name, records, record_count, note
    ) VALUES
      (submission_a, owner_a, 'SYNTHETIC_OWNER_A_CONTRIBUTION', '[{"name":"OWNER_A_MARKER"}]'::jsonb, 1, 'OWNER_A_MARKER'),
      (submission_b, owner_b, 'SYNTHETIC_OWNER_B_CONTRIBUTION', '[{"name":"OWNER_B_MARKER"}]'::jsonb, 1, 'OWNER_B_MARKER');
    INSERT INTO public.resource_contribution_items (
      submission_id, resource_id, category_id, created_resource, created_category_link
    ) VALUES
      (submission_a, resource_a, category_a, true, true),
      (submission_b, resource_b, category_b, true, true);
    INSERT INTO public.resource_contribution_audit (submission_id, action, note, affected_count)
    VALUES
      (submission_a, 'submitted', 'OWNER_A_AUDIT_MARKER', 1),
      (submission_b, 'submitted', 'OWNER_B_AUDIT_MARKER', 1);

    snap_a := public.account_export_snapshot_v2(owner_a);
    snap_b := public.account_export_snapshot_v2(owner_b);
    src_a := snap_a->'sources';
    src_b := snap_b->'sources';

    IF snap_a->'snapshot'->>'owner_subject' <> owner_a::text
      OR snap_b->'snapshot'->>'owner_subject' <> owner_b::text
      OR snap_a->'snapshot'->>'consistency' <> 'postgres_stable_function_statement_snapshot'
      OR snap_b->'snapshot'->>'consistency' <> 'postgres_stable_function_statement_snapshot' THEN
      RAISE EXCEPTION 'Snapshot owner or consistency metadata failed.';
    END IF;
    IF src_a->'profile'->'records'->0->>'display_name' <> 'SYNTHETIC_OWNER_A_PROFILE'
      OR src_b->'profile'->'records'->0->>'display_name' <> 'SYNTHETIC_OWNER_B_PROFILE' THEN RAISE EXCEPTION 'Profile owner mapping failed.'; END IF;
    IF src_a->'cloud_workspace'->'records'->0->'state'->>'classic_export_fixture' <> 'OWNER_A'
      OR src_b->'cloud_workspace'->'records'->0->'state'->>'classic_export_fixture' <> 'OWNER_B' THEN RAISE EXCEPTION 'Cloud workspace owner mapping failed.'; END IF;
    IF src_a->'saved_resource_metadata'->'records'->0->>'name' <> 'SYNTHETIC_OWNER_A_RESOURCE'
      OR src_b->'saved_resource_metadata'->'records'->0->>'name' <> 'SYNTHETIC_OWNER_B_RESOURCE' THEN RAISE EXCEPTION 'Saved-resource reconstruction failed.'; END IF;
    IF (src_a->'ask_usage'->'records'->0->>'prompts_used')::integer <> 11
      OR (src_b->'ask_usage'->'records'->0->>'prompts_used')::integer <> 22 THEN RAISE EXCEPTION 'Ask usage owner mapping failed.'; END IF;
    IF src_a->'entitlements'->'records'->0->>'plan_key' <> 'free'
      OR src_b->'entitlements'->'records'->0->>'plan_key' <> 'pro' THEN RAISE EXCEPTION 'Entitlement owner mapping failed.'; END IF;
    IF src_a->'paypal_subscription_metadata'->'records'->0->>'paypal_subscription_id' <> 'SYNTHETIC_OWNER_A_SUBSCRIPTION'
      OR src_b->'paypal_subscription_metadata'->'records'->0->>'paypal_subscription_id' <> 'SYNTHETIC_OWNER_B_SUBSCRIPTION' THEN RAISE EXCEPTION 'PayPal metadata owner mapping failed.'; END IF;
    IF src_a->'institutional_access_request'->'records'->0->>'message' <> 'OWNER_A_MARKER'
      OR src_b->'institutional_access_request'->'records'->0->>'message' <> 'OWNER_B_MARKER' THEN RAISE EXCEPTION 'Institutional request owner mapping failed.'; END IF;
    IF src_a->'provider_directory_submission'->'records'->0->>'biography' <> 'OWNER_A_MARKER'
      OR src_b->'provider_directory_submission'->'records'->0->>'biography' <> 'OWNER_B_MARKER' THEN RAISE EXCEPTION 'Provider submission owner mapping failed.'; END IF;
    IF src_a->'resource_contribution_submission'->'submissions'->0->>'name' <> 'SYNTHETIC_OWNER_A_CONTRIBUTION'
      OR src_b->'resource_contribution_submission'->'submissions'->0->>'name' <> 'SYNTHETIC_OWNER_B_CONTRIBUTION' THEN RAISE EXCEPTION 'Contribution parent mapping failed.'; END IF;
    IF src_a->'resource_contribution_submission'->'items'->0->>'resource_id' <> resource_a::text
      OR src_b->'resource_contribution_submission'->'items'->0->>'resource_id' <> resource_b::text THEN RAISE EXCEPTION 'Contribution child-item owner mapping failed.'; END IF;
    IF src_a->'resource_contribution_submission'->'audit'->0->>'submission_id' <> submission_a::text
      OR src_b->'resource_contribution_submission'->'audit'->0->>'submission_id' <> submission_b::text THEN RAISE EXCEPTION 'Contribution child-audit owner mapping failed.'; END IF;
    IF src_a->'resource_contribution_submission'->'items'->0->>'category_id' <> category_a::text
      OR src_b->'resource_contribution_submission'->'items'->0->>'category_id' <> category_b::text THEN RAISE EXCEPTION 'Contribution category mapping failed.'; END IF;

    IF src_a::text LIKE '%OWNER_B_MARKER%' OR src_a::text LIKE '%SYNTHETIC_OWNER_B%'
      OR src_a::text LIKE '%30000000-0000-4000-8000-0000000000b2%'
      OR src_b::text LIKE '%OWNER_A_MARKER%' OR src_b::text LIKE '%SYNTHETIC_OWNER_A%'
      OR src_b::text LIKE '%30000000-0000-4000-8000-0000000000a1%' THEN
      RAISE EXCEPTION 'Cross-account export leakage detected.';
    END IF;
    IF jsonb_typeof(src_a->'tenant_relationships'->'principals') <> 'array'
      OR jsonb_typeof(src_a->'learning_evidence_and_consent'->'evidence_events') <> 'array' THEN
      RAISE EXCEPTION 'Required GEA source collections were not represented.';
    END IF;

    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ROLLBACK_GEA_EXPORT_TEST_FIXTURE';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_GEA_EXPORT_TEST_FIXTURE' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS: synthetic two-owner export across server sources and contribution children/audit; counterparty data rejected; full rollback.';
END;
$gea_export_server_sources$;
