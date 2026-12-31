-- Synthetic-only integration test for R42 institutional tenant authorization.
-- Executes against the disposable local Supabase/Postgres stack in CI and rolls
-- every fixture back. Never run this against production; staging execution is
-- permitted only as an explicit rollback-only rehearsal.
BEGIN;

DO $test$
DECLARE
  actor_a uuid := gen_random_uuid();
  actor_b uuid := gen_random_uuid();
  learner_a uuid := gen_random_uuid();
  learner_b uuid := gen_random_uuid();
  educator_a uuid := gen_random_uuid();
  tenant_a jsonb;
  tenant_b jsonb;
  tenant_a_ref text;
  tenant_b_ref text;
  grant_a jsonb;
  grant_b jsonb;
  educator_grant jsonb;
  result_a jsonb;
  result_b jsonb;
  cross_a_b jsonb;
  cross_b_a jsonb;
  educator_allowed jsonb;
  educator_denied jsonb;
  revoke_result jsonb;
  after_revoke jsonb;
BEGIN
  INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, email_confirmed_at)
  VALUES
    (actor_a, 'authenticated', 'authenticated', 'syn-tenant-op-a-' || actor_a || '@example.invalid', clock_timestamp(), clock_timestamp(), clock_timestamp()),
    (actor_b, 'authenticated', 'authenticated', 'syn-tenant-op-b-' || actor_b || '@example.invalid', clock_timestamp(), clock_timestamp(), clock_timestamp()),
    (learner_a, 'authenticated', 'authenticated', 'syn-tenant-learner-a-' || learner_a || '@example.invalid', clock_timestamp(), clock_timestamp(), clock_timestamp()),
    (learner_b, 'authenticated', 'authenticated', 'syn-tenant-learner-b-' || learner_b || '@example.invalid', clock_timestamp(), clock_timestamp(), clock_timestamp()),
    (educator_a, 'authenticated', 'authenticated', 'syn-tenant-educator-a-' || educator_a || '@example.invalid', clock_timestamp(), clock_timestamp(), clock_timestamp());

  INSERT INTO private.tenant_authority_operators
    (operator_ref, auth_user_id, status, allowed_actions, verification_ref, verified_by_ref, verified_at, expires_at)
  VALUES
    ('synop_a_' || replace(actor_a::text, '-', ''), actor_a, 'active',
      ARRAY['tenant.provision','tenant.verify','tenant.role_grant.issue','tenant.role_grant.revoke'],
      'synoperatorproofa', 'synownerproofa', clock_timestamp(), clock_timestamp() + interval '1 day'),
    ('synop_b_' || replace(actor_b::text, '-', ''), actor_b, 'active',
      ARRAY['tenant.provision','tenant.verify','tenant.role_grant.issue','tenant.role_grant.revoke'],
      'synoperatorproofb', 'synownerproofb', clock_timestamp(), clock_timestamp() + interval '1 day');

  tenant_a := public.provision_tenant_v1(actor_a, 'school', 'Synthetic Institution A', 'US-CA', '1.1.0', gen_random_uuid(), 'syn-corr-a');
  tenant_b := public.provision_tenant_v1(actor_b, 'school', 'Synthetic Institution B', 'US-CA', '1.1.0', gen_random_uuid(), 'syn-corr-b');
  IF coalesce((tenant_a->>'ok')::boolean, false) IS DISTINCT FROM true
     OR coalesce((tenant_b->>'ok')::boolean, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'tenant_provision_failed: %, %', tenant_a, tenant_b;
  END IF;
  tenant_a_ref := tenant_a->>'tenant_ref';
  tenant_b_ref := tenant_b->>'tenant_ref';

  result_a := public.verify_tenant_v1(actor_a, tenant_a_ref, 'manual_review', 'synverifya', 'syn-self-verify-a');
  IF result_a->>'reason_code' IS DISTINCT FROM 'dual_control_required' THEN
    RAISE EXCEPTION 'tenant_verification_did_not_enforce_dual_control: %', result_a;
  END IF;
  result_a := public.verify_tenant_v1(actor_b, tenant_a_ref, 'manual_review', 'synverifya2', 'syn-verify-a');
  result_b := public.verify_tenant_v1(actor_a, tenant_b_ref, 'manual_review', 'synverifyb', 'syn-verify-b');
  IF coalesce((result_a->>'ok')::boolean, false) IS DISTINCT FROM true
     OR coalesce((result_b->>'ok')::boolean, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'tenant_second_operator_verification_failed: %, %', result_a, result_b;
  END IF;

  grant_a := public.issue_tenant_role_grant_v1(
    actor_a, learner_a, tenant_a_ref, 'learner', 'tenant', ARRAY[tenant_a_ref],
    ARRAY['learning.workspace.read.self','learning.evidence.read.self'],
    'synlearnergranta', gen_random_uuid(), clock_timestamp() + interval '1 day', 'syn-grant-a'
  );
  grant_b := public.issue_tenant_role_grant_v1(
    actor_b, learner_b, tenant_b_ref, 'learner', 'tenant', ARRAY[tenant_b_ref],
    ARRAY['learning.workspace.read.self','learning.evidence.read.self'],
    'synlearnergrantb', gen_random_uuid(), clock_timestamp() + interval '1 day', 'syn-grant-b'
  );
  IF coalesce((grant_a->>'ok')::boolean, false) IS DISTINCT FROM true
     OR coalesce((grant_b->>'ok')::boolean, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'learner_grant_creation_failed: %, %', grant_a, grant_b;
  END IF;

  result_a := public.authorize_tenant_capability_v1(learner_a, tenant_a_ref, 'learning.evidence.read.self', 'tenant', tenant_a_ref, 'syn-auth-a-a');
  result_b := public.authorize_tenant_capability_v1(learner_b, tenant_b_ref, 'learning.evidence.read.self', 'tenant', tenant_b_ref, 'syn-auth-b-b');
  cross_a_b := public.authorize_tenant_capability_v1(learner_a, tenant_b_ref, 'learning.evidence.read.self', 'tenant', tenant_b_ref, 'syn-cross-a-b');
  cross_b_a := public.authorize_tenant_capability_v1(learner_b, tenant_a_ref, 'learning.evidence.read.self', 'tenant', tenant_a_ref, 'syn-cross-b-a');
  IF coalesce((result_a->>'allowed')::boolean, false) IS DISTINCT FROM true
     OR coalesce((result_b->>'allowed')::boolean, false) IS DISTINCT FROM true
     OR coalesce((cross_a_b->>'allowed')::boolean, true) IS DISTINCT FROM false
     OR coalesce((cross_b_a->>'allowed')::boolean, true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'cross_tenant_isolation_check_failed: %, %, %, %', result_a, result_b, cross_a_b, cross_b_a;
  END IF;

  educator_grant := public.issue_tenant_role_grant_v1(
    actor_a, educator_a, tenant_a_ref, 'educator', 'learner', ARRAY['learner:syn-a'],
    ARRAY['learning.evidence.read.assigned','class.roster.read.assigned'],
    'syneducatorgrant', gen_random_uuid(), clock_timestamp() + interval '1 day', 'syn-educator-grant'
  );
  IF coalesce((educator_grant->>'ok')::boolean, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'educator_scope_grant_failed: %', educator_grant;
  END IF;
  educator_allowed := public.authorize_tenant_capability_v1(educator_a, tenant_a_ref, 'learning.evidence.read.assigned', 'learner', 'learner:syn-a', 'syn-educator-allowed');
  educator_denied := public.authorize_tenant_capability_v1(educator_a, tenant_a_ref, 'learning.evidence.read.assigned', 'learner', 'learner:syn-b', 'syn-educator-denied');
  IF coalesce((educator_allowed->>'allowed')::boolean, false) IS DISTINCT FROM true
     OR coalesce((educator_denied->>'allowed')::boolean, true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'educator_resource_scope_check_failed: %, %', educator_allowed, educator_denied;
  END IF;

  revoke_result := public.revoke_tenant_role_grant_v1(actor_a, tenant_a_ref, (grant_a->>'grant_id')::uuid, 'syn-revoke-a');
  after_revoke := public.authorize_tenant_capability_v1(learner_a, tenant_a_ref, 'learning.evidence.read.self', 'tenant', tenant_a_ref, 'syn-after-revoke');
  IF coalesce((revoke_result->>'ok')::boolean, false) IS DISTINCT FROM true
     OR coalesce((after_revoke->>'allowed')::boolean, true) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'grant_revocation_not_enforced: %, %', revoke_result, after_revoke;
  END IF;

  RAISE NOTICE 'PASS: tenant dual-control, learner isolation, educator resource scope, and grant revocation.';
END;
$test$;

ROLLBACK;
