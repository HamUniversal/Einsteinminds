-- Acceptance-only integration test for main-app and Classic saved-resource export.
-- Execute against an isolated Supabase Acceptance project. Every row is synthetic
-- and the transaction is rolled back. Do not run against production.
BEGIN;
DO $gea_classic_saved_scope$
DECLARE
  owner_a uuid := gen_random_uuid();
  owner_b uuid := gen_random_uuid();
  resource_a_main uuid := gen_random_uuid();
  resource_a_classic uuid := gen_random_uuid();
  resource_b_main uuid := gen_random_uuid();
  resource_b_classic uuid := gen_random_uuid();
  resource_unselected uuid := gen_random_uuid();
  snapshot_a jsonb;
  snapshot_b jsonb;
  rows_a jsonb;
  rows_b jsonb;
BEGIN
  INSERT INTO auth.users (
    id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) VALUES
    (owner_a, 'authenticated', 'authenticated',
     'gea-classic-a-' || replace(owner_a::text, '-', '') || '@example.invalid',
     '', now(), '{"provider":"email","providers":["email"]}'::jsonb,
     '{"display_name":"Synthetic A"}'::jsonb, now(), now()),
    (owner_b, 'authenticated', 'authenticated',
     'gea-classic-b-' || replace(owner_b::text, '-', '') || '@example.invalid',
     '', now(), '{"provider":"email","providers":["email"]}'::jsonb,
     '{"display_name":"Synthetic B"}'::jsonb, now(), now());

  INSERT INTO public.resources (id, canonical_url, official_domain, name) VALUES
    (resource_a_main, 'https://gea-a-main.example.invalid/', 'gea-a-main.example.invalid', 'Synthetic A main-app saved'),
    (resource_a_classic, 'https://gea-a-classic.example.invalid/', 'gea-a-classic.example.invalid', 'Synthetic A Classic saved'),
    (resource_b_main, 'https://gea-b-main.example.invalid/', 'gea-b-main.example.invalid', 'Synthetic B main-app saved'),
    (resource_b_classic, 'https://gea-b-classic.example.invalid/', 'gea-b-classic.example.invalid', 'Synthetic B Classic saved'),
    (resource_unselected, 'https://gea-unselected.example.invalid/', 'gea-unselected.example.invalid', 'Synthetic unselected resource');

  INSERT INTO public.user_workspaces (user_id, state) VALUES
    (owner_a, jsonb_build_object(
      'user', jsonb_build_object('saved', jsonb_build_array(resource_a_main::text)),
      'saved', jsonb_build_array(resource_a_classic::text, resource_a_main::text)
    )),
    (owner_b, jsonb_build_object(
      'user', jsonb_build_object('saved', jsonb_build_array(resource_b_main::text)),
      'saved', jsonb_build_array(resource_b_classic::text)
    ));

  snapshot_a := public.account_export_snapshot_v2(owner_a);
  snapshot_b := public.account_export_snapshot_v2(owner_b);
  rows_a := snapshot_a #> '{sources,saved_resource_metadata,records}';
  rows_b := snapshot_b #> '{sources,saved_resource_metadata,records}';

  IF jsonb_array_length(rows_a) <> 2 OR jsonb_array_length(rows_b) <> 2 THEN
    RAISE EXCEPTION 'Expected two owner-scoped resources per synthetic account; got A=% B=%',
      jsonb_array_length(rows_a), jsonb_array_length(rows_b);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(rows_a) r WHERE r->>'id' = resource_a_main::text)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(rows_a) r WHERE r->>'id' = resource_a_classic::text)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(rows_a) r WHERE r->>'id' IN (resource_b_main::text, resource_b_classic::text, resource_unselected::text))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(rows_a) r WHERE r->>'owner_user_id' <> owner_a::text) THEN
    RAISE EXCEPTION 'Owner A export leaked, omitted, or misattributed a resource';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(rows_b) r WHERE r->>'id' = resource_b_main::text)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(rows_b) r WHERE r->>'id' = resource_b_classic::text)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(rows_b) r WHERE r->>'id' IN (resource_a_main::text, resource_a_classic::text, resource_unselected::text))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(rows_b) r WHERE r->>'owner_user_id' <> owner_b::text) THEN
    RAISE EXCEPTION 'Owner B export leaked, omitted, or misattributed a resource';
  END IF;
END;
$gea_classic_saved_scope$;
ROLLBACK;
