-- Production GEA candidate migration 20261224112106.
-- Derived from reviewed source module: supabase/r42/tenant_authority_services.sql
-- Source Git blob SHA-1: 2dab5ffe891468b663f440480c6c0627b8470bd6
-- Additive schema and RPC foundation only. No tenant/learner records or feature flags are enabled.
-- Learner capture remains disabled; no Edge Functions are deployed by this migration.

begin;

-- Tenant creation and verification are separate, dual-control operations.
alter table private.tenant_registry
  add column if not exists provisioned_by_ref text,
  add column if not exists provisioning_key uuid;

create unique index if not exists tenant_registry_provisioning_idempotency_idx
  on private.tenant_registry(provisioned_by_ref, provisioning_key)
  where provisioned_by_ref is not null and provisioning_key is not null;

do $constraints$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'private.tenant_registry'::regclass
      and conname = 'tenant_registry_provisioned_by_ref_opaque'
  ) then
    alter table private.tenant_registry
      add constraint tenant_registry_provisioned_by_ref_opaque
      check (provisioned_by_ref is null or provisioned_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$');
  end if;
end
$constraints$;

-- This registry is deliberately empty after migration. It is populated only
-- through a separately controlled service-role administrative procedure.
create table if not exists private.tenant_authority_operators (
  operator_ref text primary key check (
    operator_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active','suspended','revoked')),
  allowed_actions text[] not null,
  verification_ref text not null check (
    verification_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  verified_by_ref text not null check (
    verified_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  verified_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint tenant_authority_operator_actions_valid check (
    cardinality(allowed_actions) > 0
    and array_position(allowed_actions, null) is null
    and array_position(allowed_actions, '') is null
    and allowed_actions <@ array[
      'tenant.provision',
      'tenant.verify',
      'tenant.role_grant.issue',
      'tenant.role_grant.revoke'
    ]::text[]
  ),
  constraint tenant_authority_operator_expiry_valid check (expires_at > verified_at)
);
create index if not exists tenant_authority_operators_status_expiry_idx
  on private.tenant_authority_operators(status, expires_at);

-- Expand the minimal append-only journal with the service decisions.
alter table private.tenant_authority_events
  drop constraint if exists tenant_authority_events_action_check;
alter table private.tenant_authority_events
  drop constraint if exists tenant_authority_events_action_v2_check;
alter table private.tenant_authority_events
  add constraint tenant_authority_events_action_v2_check check (action in (
    'principal_ref.created','tenant.created','tenant.status_changed',
    'tenant.hierarchy_linked','tenant.hierarchy_revoked',
    'role_grant.issued','role_grant.revoked',
    'learner_relationship.verified','learner_relationship.revoked',
    'tenant.provision_denied','tenant.verify_denied',
    'role_grant.issue_denied','role_grant.revoke_denied',
    'capability.authorized','capability.denied'
  ));

alter table private.tenant_authority_operators enable row level security;
revoke all on table private.tenant_authority_operators from public, anon, authenticated;
grant select, insert, update on table private.tenant_authority_operators to service_role;
revoke delete, truncate, references, trigger
  on table private.tenant_authority_operators from service_role;

-- Server-only operator lookup. A login by itself is never tenant authority.
create or replace function private.active_tenant_authority_operator(
  p_actor_user_id uuid,
  p_required_action text
)
returns text
language sql
security invoker
set search_path = ''
as $function$
  select authority.operator_ref
  from private.tenant_authority_operators authority
  where authority.auth_user_id = p_actor_user_id
    and authority.status = 'active'
    and authority.allowed_actions @> array[p_required_action]::text[]
    and authority.verified_at <= clock_timestamp()
    and authority.expires_at > clock_timestamp()
  limit 1
$function$;

-- Resolve or create an opaque principal reference only inside a trusted
-- service operation. The raw Auth UUID is never returned to the caller.
create or replace function private.resolve_or_create_learning_principal_ref(
  p_auth_user_id uuid,
  p_correlation_ref text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_principal_ref text;
  v_status text;
begin
  select principal_ref, status
    into v_principal_ref, v_status
  from private.learning_principal_refs
  where auth_user_id = p_auth_user_id;

  if not found then
    insert into private.learning_principal_refs(auth_user_id)
    values (p_auth_user_id)
    on conflict (auth_user_id) do nothing
    returning principal_ref, status
      into v_principal_ref, v_status;

    if v_principal_ref is not null then
      insert into private.tenant_authority_events(
        actor_ref, subject_ref, action, decision, reason_code, correlation_ref
      ) values (
        null, v_principal_ref, 'principal_ref.created', 'allowed',
        'server_principal_mapping_created', p_correlation_ref
      );
    else
      select principal_ref, status
        into v_principal_ref, v_status
      from private.learning_principal_refs
      where auth_user_id = p_auth_user_id;
    end if;
  end if;

  if v_principal_ref is null or v_status is distinct from 'active' then
    raise exception using errcode = '42501', message = 'PRINCIPAL_NOT_ACTIVE';
  end if;

  return v_principal_ref;
end;
$function$;

-- Create an unverified tenant request. Activation requires a different,
-- separately verified operator through verify_tenant_v1.
create or replace function public.provision_tenant_v1(
  p_actor_user_id uuid,
  p_tenant_type text,
  p_display_name text,
  p_jurisdiction text,
  p_policy_version text,
  p_idempotency_key uuid,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_operator_ref text;
  v_existing private.tenant_registry%rowtype;
  v_tenant private.tenant_registry%rowtype;
begin
  v_operator_ref := private.active_tenant_authority_operator(p_actor_user_id, 'tenant.provision');

  if v_operator_ref is null then
    insert into private.tenant_authority_events(
      action, decision, reason_code, correlation_ref
    ) values (
      'tenant.provision_denied', 'denied', 'operator_not_authorized', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'operator_not_authorized');
  end if;

  select * into v_existing
  from private.tenant_registry
  where provisioned_by_ref = v_operator_ref
    and provisioning_key = p_idempotency_key;

  if found then
    if v_existing.tenant_type = p_tenant_type
      and v_existing.display_name = p_display_name
      and v_existing.jurisdiction = p_jurisdiction
      and v_existing.policy_version = p_policy_version then
      return jsonb_build_object(
        'ok', true, 'tenant_ref', v_existing.tenant_ref,
        'status', v_existing.status, 'replayed', true
      );
    end if;

    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, action, decision, reason_code, correlation_ref
    ) values (
      v_existing.tenant_ref, v_operator_ref, 'tenant.provision_denied',
      'denied', 'idempotency_conflict', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'idempotency_conflict');
  end if;

  insert into private.tenant_registry(
    tenant_type, display_name, status, jurisdiction,
    verification_status, policy_version, provisioned_by_ref, provisioning_key
  ) values (
    p_tenant_type, p_display_name, 'pending_verification', p_jurisdiction,
    'pending', p_policy_version, v_operator_ref, p_idempotency_key
  )
  returning * into v_tenant;

  insert into private.tenant_authority_events(
    tenant_ref, actor_ref, object_ref, action, decision, reason_code, correlation_ref
  ) values (
    v_tenant.tenant_ref, v_operator_ref, v_tenant.tenant_ref,
    'tenant.created', 'allowed', 'pending_verification', p_correlation_ref
  );

  return jsonb_build_object(
    'ok', true, 'tenant_ref', v_tenant.tenant_ref,
    'status', v_tenant.status, 'replayed', false
  );
end;
$function$;

-- Verification is dual-control: the provisioner cannot activate their own
-- tenant request. Evidence is a reference, never an uploaded document here.
create or replace function public.verify_tenant_v1(
  p_actor_user_id uuid,
  p_tenant_ref text,
  p_verification_method text,
  p_verification_ref text,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_operator_ref text;
  v_tenant private.tenant_registry%rowtype;
begin
  v_operator_ref := private.active_tenant_authority_operator(p_actor_user_id, 'tenant.verify');

  select * into v_tenant
  from private.tenant_registry
  where tenant_ref = p_tenant_ref
  for update;

  if v_operator_ref is null then
    insert into private.tenant_authority_events(
      tenant_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, 'tenant.verify_denied', 'denied',
      'operator_not_authorized', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'operator_not_authorized');
  end if;

  if v_tenant.tenant_ref is null then
    insert into private.tenant_authority_events(
      actor_ref, object_ref, action, decision, reason_code, correlation_ref
    ) values (
      v_operator_ref, p_tenant_ref, 'tenant.verify_denied', 'denied',
      'tenant_not_found', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'tenant_not_found');
  end if;

  if v_tenant.provisioned_by_ref = v_operator_ref then
    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, object_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, v_operator_ref, p_tenant_ref, 'tenant.verify_denied',
      'denied', 'dual_control_required', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'dual_control_required');
  end if;

  if v_tenant.status = 'active'
    and v_tenant.verification_status = 'verified'
    and v_tenant.verification_ref = p_verification_ref
    and v_tenant.verified_by_ref = v_operator_ref then
    return jsonb_build_object('ok', true, 'tenant_ref', p_tenant_ref, 'status', 'active', 'replayed', true);
  end if;

  if v_tenant.status <> 'pending_verification'
    or v_tenant.verification_status <> 'pending' then
    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, object_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, v_operator_ref, p_tenant_ref, 'tenant.verify_denied',
      'denied', 'tenant_not_pending', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'tenant_not_pending');
  end if;

  update private.tenant_registry
  set status = 'active',
      verification_status = 'verified',
      verification_method = p_verification_method,
      verification_ref = p_verification_ref,
      verified_by_ref = v_operator_ref,
      verified_at = clock_timestamp(),
      updated_at = clock_timestamp()
  where tenant_ref = p_tenant_ref;

  insert into private.tenant_authority_events(
    tenant_ref, actor_ref, object_ref, action, decision, reason_code, correlation_ref
  ) values (
    p_tenant_ref, v_operator_ref, p_tenant_ref, 'tenant.status_changed',
    'allowed', 'tenant_verified', p_correlation_ref
  );

  return jsonb_build_object('ok', true, 'tenant_ref', p_tenant_ref, 'status', 'active', 'replayed', false);
end;
$function$;

-- Server-issued, verified, expiring and explicitly scoped role grant. This
-- operation never infers a class/course assignment or a guardian permission.
create or replace function public.issue_tenant_role_grant_v1(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_tenant_ref text,
  p_role_key text,
  p_scope_type text,
  p_resource_refs text[],
  p_capabilities text[],
  p_verification_ref text,
  p_idempotency_key uuid,
  p_expires_at timestamptz,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_operator_ref text;
  v_principal_ref text;
  v_tenant private.tenant_registry%rowtype;
  v_existing private.tenant_role_grants%rowtype;
  v_grant private.tenant_role_grants%rowtype;
begin
  v_operator_ref := private.active_tenant_authority_operator(p_actor_user_id, 'tenant.role_grant.issue');

  if p_actor_user_id = p_target_user_id then
    insert into private.tenant_authority_events(
      tenant_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, 'role_grant.issue_denied', 'denied',
      'self_grant_prohibited', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'self_grant_prohibited');
  end if;

  if v_operator_ref is null then
    insert into private.tenant_authority_events(
      tenant_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, 'role_grant.issue_denied', 'denied',
      'operator_not_authorized', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'operator_not_authorized');
  end if;

  select * into v_tenant
  from private.tenant_registry
  where tenant_ref = p_tenant_ref;

  if v_tenant.tenant_ref is null or v_tenant.status <> 'active'
    or v_tenant.verification_status <> 'verified' then
    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, v_operator_ref, 'role_grant.issue_denied', 'denied',
      'tenant_not_active', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'tenant_not_active');
  end if;

  v_principal_ref := private.resolve_or_create_learning_principal_ref(
    p_target_user_id, p_correlation_ref
  );

  select * into v_existing
  from private.tenant_role_grants
  where tenant_ref = p_tenant_ref
    and principal_ref = v_principal_ref
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.role_key = p_role_key
      and v_existing.scope_type = p_scope_type
      and v_existing.resource_refs = p_resource_refs
      and v_existing.capabilities = p_capabilities
      and v_existing.expires_at = p_expires_at then
      return jsonb_build_object(
        'ok', true, 'grant_id', v_existing.grant_id,
        'principal_ref', v_principal_ref, 'status', v_existing.status, 'replayed', true
      );
    end if;

    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, subject_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, v_operator_ref, v_principal_ref, 'role_grant.issue_denied',
      'denied', 'idempotency_conflict', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'idempotency_conflict');
  end if;

  insert into private.tenant_role_grants(
    principal_ref, tenant_ref, role_key, scope_type, resource_refs,
    capabilities, status, issuer_ref, verification_status,
    verification_method, verification_ref, verified_by_ref, verified_at,
    policy_version, idempotency_key, expires_at
  ) values (
    v_principal_ref, p_tenant_ref, p_role_key, p_scope_type, p_resource_refs,
    p_capabilities, 'active', v_operator_ref, 'verified',
    'manual_review', p_verification_ref, v_operator_ref, clock_timestamp(),
    v_tenant.policy_version, p_idempotency_key, p_expires_at
  )
  returning * into v_grant;

  insert into private.tenant_authority_events(
    tenant_ref, actor_ref, subject_ref, object_ref, action, decision, reason_code, correlation_ref
  ) values (
    p_tenant_ref, v_operator_ref, v_principal_ref, v_grant.grant_id::text,
    'role_grant.issued', 'allowed', 'verified_grant_issued', p_correlation_ref
  );

  return jsonb_build_object(
    'ok', true, 'grant_id', v_grant.grant_id,
    'principal_ref', v_principal_ref, 'status', v_grant.status, 'replayed', false
  );
end;
$function$;

create or replace function public.revoke_tenant_role_grant_v1(
  p_actor_user_id uuid,
  p_tenant_ref text,
  p_grant_id uuid,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_operator_ref text;
  v_grant private.tenant_role_grants%rowtype;
begin
  v_operator_ref := private.active_tenant_authority_operator(p_actor_user_id, 'tenant.role_grant.revoke');

  select * into v_grant
  from private.tenant_role_grants
  where grant_id = p_grant_id
    and tenant_ref = p_tenant_ref
  for update;

  if v_operator_ref is null then
    insert into private.tenant_authority_events(
      tenant_ref, object_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, p_grant_id::text, 'role_grant.revoke_denied',
      'denied', 'operator_not_authorized', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'operator_not_authorized');
  end if;

  if v_grant.grant_id is null then
    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, object_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, v_operator_ref, p_grant_id::text, 'role_grant.revoke_denied',
      'denied', 'grant_not_found', p_correlation_ref
    );
    return jsonb_build_object('ok', false, 'reason_code', 'grant_not_found');
  end if;

  if v_grant.status = 'revoked' then
    return jsonb_build_object('ok', true, 'grant_id', p_grant_id, 'status', 'revoked', 'replayed', true);
  end if;

  update private.tenant_role_grants
  set status = 'revoked', revoked_at = clock_timestamp()
  where grant_id = p_grant_id;

  insert into private.tenant_authority_events(
    tenant_ref, actor_ref, subject_ref, object_ref, action, decision, reason_code, correlation_ref
  ) values (
    p_tenant_ref, v_operator_ref, v_grant.principal_ref, p_grant_id::text,
    'role_grant.revoked', 'allowed', 'grant_revoked', p_correlation_ref
  );

  return jsonb_build_object('ok', true, 'grant_id', p_grant_id, 'status', 'revoked', 'replayed', false);
end;
$function$;

-- Request-time authorization checks current server state. Hierarchy links,
-- stale JWT claims, browser-selected IDs and relationship records grant nothing.
create or replace function public.authorize_tenant_capability_v1(
  p_subject_user_id uuid,
  p_tenant_ref text,
  p_capability text,
  p_scope_type text,
  p_resource_ref text,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_principal_ref text;
  v_principal_status text;
  v_tenant_status text;
  v_grant_id uuid;
  v_role_key text;
  v_reason_code text;
begin
  select principal_ref, status
    into v_principal_ref, v_principal_status
  from private.learning_principal_refs
  where auth_user_id = p_subject_user_id;

  if v_principal_ref is null or v_principal_status <> 'active' then
    v_reason_code := 'principal_not_active';
  else
    select status into v_tenant_status
    from private.tenant_registry
    where tenant_ref = p_tenant_ref
      and verification_status = 'verified';

    if v_tenant_status is distinct from 'active' then
      v_reason_code := 'tenant_not_active';
    else
      select grant_row.grant_id, grant_row.role_key
        into v_grant_id, v_role_key
      from private.tenant_role_grants grant_row
      where grant_row.principal_ref = v_principal_ref
        and grant_row.tenant_ref = p_tenant_ref
        and grant_row.status = 'active'
        and grant_row.verification_status = 'verified'
        and grant_row.valid_from <= clock_timestamp()
        and grant_row.expires_at > clock_timestamp()
        and grant_row.capabilities @> array[p_capability]::text[]
        and (
          (
            p_scope_type = 'tenant'
            and grant_row.scope_type = 'tenant'
            and p_resource_ref = p_tenant_ref
            and grant_row.resource_refs @> array[p_tenant_ref]::text[]
          )
          or (
            grant_row.scope_type = p_scope_type
            and grant_row.resource_refs @> array[p_resource_ref]::text[]
          )
        )
      order by grant_row.expires_at asc, grant_row.grant_id asc
      limit 1;

      if v_grant_id is null then
        v_reason_code := 'capability_not_granted';
      else
        v_reason_code := 'capability_granted';
      end if;
    end if;
  end if;

  if v_reason_code = 'capability_granted' then
    insert into private.tenant_authority_events(
      tenant_ref, actor_ref, subject_ref, object_ref, action, decision, reason_code, correlation_ref
    ) values (
      p_tenant_ref, v_principal_ref, v_principal_ref, p_resource_ref,
      'capability.authorized', 'allowed', v_reason_code, p_correlation_ref
    );
    return jsonb_build_object(
      'ok', true, 'allowed', true, 'reason_code', v_reason_code,
      'role_key', v_role_key, 'grant_id', v_grant_id
    );
  end if;

  insert into private.tenant_authority_events(
    tenant_ref, actor_ref, subject_ref, object_ref, action, decision, reason_code, correlation_ref
  ) values (
    p_tenant_ref, v_principal_ref, v_principal_ref, p_resource_ref,
    'capability.denied', 'denied', v_reason_code, p_correlation_ref
  );

  return jsonb_build_object(
    'ok', true, 'allowed', false, 'reason_code', v_reason_code,
    'role_key', null, 'grant_id', null
  );
end;
$function$;

-- RLS and least privilege. The journal remains append-only even for service_role.
revoke all on function private.active_tenant_authority_operator(uuid,text)
  from public, anon, authenticated;
revoke all on function private.resolve_or_create_learning_principal_ref(uuid,text)
  from public, anon, authenticated;

grant execute on function private.active_tenant_authority_operator(uuid,text) to service_role;
grant execute on function private.resolve_or_create_learning_principal_ref(uuid,text) to service_role;

revoke all on function public.provision_tenant_v1(uuid,text,text,text,text,uuid,text)
  from public, anon, authenticated;
revoke all on function public.verify_tenant_v1(uuid,text,text,text,text)
  from public, anon, authenticated;
revoke all on function public.issue_tenant_role_grant_v1(uuid,uuid,text,text,text,text[],text[],text,uuid,timestamptz,text)
  from public, anon, authenticated;
revoke all on function public.revoke_tenant_role_grant_v1(uuid,text,uuid,text)
  from public, anon, authenticated;
revoke all on function public.authorize_tenant_capability_v1(uuid,text,text,text,text,text)
  from public, anon, authenticated;

grant execute on function public.provision_tenant_v1(uuid,text,text,text,text,uuid,text) to service_role;
grant execute on function public.verify_tenant_v1(uuid,text,text,text,text) to service_role;
grant execute on function public.issue_tenant_role_grant_v1(uuid,uuid,text,text,text,text[],text[],text,uuid,timestamptz,text) to service_role;
grant execute on function public.revoke_tenant_role_grant_v1(uuid,text,uuid,text) to service_role;
grant execute on function public.authorize_tenant_capability_v1(uuid,text,text,text,text,text) to service_role;

commit;
