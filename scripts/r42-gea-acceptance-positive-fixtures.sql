-- GEA hosted-positive acceptance fixtures.
--
-- TARGET: isolated Einsteinminds-R42-Acceptance only:
--   Supabase project ref vtxgzbpywzfsxuqrbcfn
--
-- This is NOT a production migration. It creates only two service-role RPCs
-- needed by scripts/test-r42-gea-acceptance-http.mjs. Never apply to production.
--
-- Fail-closed operator preflight:
-- 1. In the acceptance project's SQL editor, first run:
--      SET r42.acceptance_project_ref = 'vtxgzbpywzfsxuqrbcfn';
-- 2. Then execute this file in that same SQL-editor session.
-- 3. If the custom session marker is absent/wrong or the GEA tables are absent,
--    the transaction aborts before creating either helper.
--
-- The helpers accept only reserved r42-gea-acceptance-*@synthetic.invalid
-- identities with server-written app_metadata. They are executable only by
-- service_role; anon and authenticated cannot call them. Cleanup deliberately
-- preserves append-only tenant_authority_events audit evidence.

begin;

do $guard$
begin
  if current_setting('r42.acceptance_project_ref', true)
     is distinct from 'vtxgzbpywzfsxuqrbcfn' then
    raise exception 'acceptance_project_ref_session_guard_failed'
      using errcode = '42501';
  end if;

  if to_regclass('private.tenant_authority_operators') is null
     or to_regclass('private.tenant_registry') is null
     or to_regclass('private.tenant_role_grants') is null
     or to_regclass('private.learning_principal_refs') is null
     or to_regclass('private.tenant_authority_events') is null then
    raise exception 'acceptance_gea_schema_not_present'
      using errcode = '55000';
  end if;
end;
$guard$;

create or replace function public.acceptance_seed_synthetic_operator_v1(p_user_id uuid, p_role text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'private', 'auth'
as $function$
declare
  v_email text;
  v_metadata jsonb;
  v_operator_ref text;
  v_actions text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  if p_role not in ('provisioner', 'verifier') then
    raise exception 'invalid_acceptance_operator_role' using errcode = '22023';
  end if;

  select lower(email), raw_app_meta_data
    into v_email, v_metadata
  from auth.users
  where id = p_user_id
  for key share;

  if not found
     or coalesce(v_metadata->>'r42_gea_acceptance_test', 'false') <> 'true'
     or coalesce(v_metadata->>'r42_gea_acceptance_role', '') <> p_role
     or v_email not like ('r42-gea-acceptance-' || p_role || '-%@synthetic.invalid') then
    raise exception 'synthetic_acceptance_identity_required' using errcode = '42501';
  end if;

  if exists (
    select 1 from private.tenant_authority_operators
    where auth_user_id = p_user_id
  ) then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;

  v_operator_ref := 'operator:acceptance-test-' ||
    substr(replace(gen_random_uuid()::text, '-', ''), 1, 24);

  if p_role = 'provisioner' then
    v_actions := array['tenant.provision','tenant.verify']::text[];
  else
    v_actions := array[
      'tenant.verify','tenant.role_grant.issue','tenant.role_grant.revoke'
    ]::text[];
  end if;

  insert into private.tenant_authority_operators(
    operator_ref, auth_user_id, status, allowed_actions,
    verification_ref, verified_by_ref, verified_at, expires_at
  ) values (
    v_operator_ref,
    p_user_id,
    'active',
    v_actions,
    'verification:acceptance-synthetic-bootstrap',
    'issuer:acceptance-synthetic-fixture',
    clock_timestamp(),
    clock_timestamp() + interval '2 hours'
  );

  return jsonb_build_object('ok', true, 'replayed', false);
end;
$function$;

revoke all on function public.acceptance_seed_synthetic_operator_v1(uuid,text)
  from public, anon, authenticated;
grant execute on function public.acceptance_seed_synthetic_operator_v1(uuid,text)
  to service_role;

create or replace function public.acceptance_cleanup_synthetic_tenant_v1(p_tenant_ref text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'private', 'auth'
as $function$
declare
  v_display_name text;
  v_deleted_grants integer;
  v_deleted_tenants integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select display_name
    into v_display_name
  from private.tenant_registry
  where tenant_ref = p_tenant_ref
  for update;

  if not found or v_display_name not like 'Synthetic Acceptance - %' then
    raise exception 'synthetic_acceptance_tenant_required' using errcode = '42501';
  end if;

  if exists (select 1 from private.learner_relationships where tenant_ref = p_tenant_ref)
     or exists (select 1 from private.learning_evidence_identity_refs where tenant_ref = p_tenant_ref)
     or exists (select 1 from private.learning_evidence_disclosure_events where tenant_ref = p_tenant_ref)
     or exists (select 1 from private.learning_evidence_purpose_policy_mappings where tenant_ref = p_tenant_ref)
     or exists (select 1 from private.learning_evidence_tenant_event_refs where tenant_ref = p_tenant_ref)
     or exists (select 1 from private.tenant_hierarchy_links
                where parent_tenant_ref = p_tenant_ref or child_tenant_ref = p_tenant_ref) then
    raise exception 'synthetic_tenant_has_unexpected_dependent_rows' using errcode = '23503';
  end if;

  delete from private.tenant_role_grants
  where tenant_ref = p_tenant_ref;
  get diagnostics v_deleted_grants = row_count;

  delete from private.tenant_registry
  where tenant_ref = p_tenant_ref;
  get diagnostics v_deleted_tenants = row_count;

  return jsonb_build_object(
    'ok', true,
    'deleted_role_grants', v_deleted_grants,
    'deleted_tenants', v_deleted_tenants,
    'authority_audit_events_retained', true
  );
end;
$function$;

revoke all on function public.acceptance_cleanup_synthetic_tenant_v1(text)
  from public, anon, authenticated;
grant execute on function public.acceptance_cleanup_synthetic_tenant_v1(text)
  to service_role;

commit;
