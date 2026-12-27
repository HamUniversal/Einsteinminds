-- Production GEA candidate migration 20261224112103.
-- Derived from reviewed source module: supabase/r42/institutional_tenancy.sql
-- Source Git blob SHA-1: 8034a45bcc26b07ab7b4c8e9ce6b6ae28b32603b
-- Additive schema and RPC foundation only. No tenant/learner records or feature flags are enabled.
-- Learner capture remains disabled; no Edge Functions are deployed by this migration.

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

create schema if not exists private;
grant usage on schema private to service_role;

-- Stable opaque principal references are the only principal identifiers that
-- may leave the identity boundary. The Auth UUID remains server-internal.
create table if not exists private.learning_principal_refs (
  principal_ref text primary key default (
    'principal:' || replace(gen_random_uuid()::text, '-', '')
  ),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active','suspended','closed')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint learning_principal_refs_opaque check (
    principal_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  )
);
create index if not exists learning_principal_refs_status_idx
  on private.learning_principal_refs(status);

-- An organization boundary is independent from account identity and role.
create table if not exists private.tenant_registry (
  tenant_ref text primary key default (
    'tenant:' || replace(gen_random_uuid()::text, '-', '')
  ),
  tenant_type text not null check (tenant_type in (
    'school','district','higher_education','training_provider',
    'employer','workforce_agency'
  )),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 160),
  status text not null default 'pending_verification'
    check (status in ('pending_verification','active','suspended','closed')),
  jurisdiction text not null check (char_length(btrim(jurisdiction)) between 2 and 120),
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','failed')),
  verification_method text check (verification_method is null or verification_method in (
    'institutional_idp','signed_roster','verified_admin_invitation','manual_review'
  )),
  verification_ref text,
  verified_by_ref text,
  verified_at timestamptz,
  policy_version text not null check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint tenant_registry_opaque check (
    tenant_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  constraint tenant_registry_verification_complete check (
    verification_status <> 'verified'
    or (
      verification_method is not null
      and verification_ref IS NOT NULL AND verification_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
      and verified_by_ref IS NOT NULL AND verified_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
      and verified_at is not null
    )
  ),
  constraint active_tenant_is_verified check (
    status <> 'active' or verification_status = 'verified'
  )
);
create index if not exists tenant_registry_status_type_idx
  on private.tenant_registry(status, tenant_type);

-- Parent/child hierarchy describes organization structure only. It never
-- creates inherited membership, role, consent, or learner-data access.
create table if not exists private.tenant_hierarchy_links (
  link_id uuid primary key default gen_random_uuid(),
  parent_tenant_ref text not null references private.tenant_registry(tenant_ref),
  child_tenant_ref text not null references private.tenant_registry(tenant_ref),
  status text not null default 'active' check (status in ('active','revoked')),
  created_by_ref text not null check (
    created_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  created_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  constraint tenant_hierarchy_not_self check (parent_tenant_ref <> child_tenant_ref),
  constraint tenant_hierarchy_pair_unique unique (parent_tenant_ref, child_tenant_ref),
  constraint tenant_hierarchy_revocation_consistent check (
    (status = 'active' and revoked_at is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);
create index if not exists tenant_hierarchy_child_idx
  on private.tenant_hierarchy_links(child_tenant_ref, status);

create or replace function private.prevent_tenant_hierarchy_cycle()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_cycle boolean;
  v_parent_status text;
  v_child_status text;
begin
  -- Serialize graph mutations so concurrent opposite edges cannot create a
  -- cycle through a write-skew race.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('einsteinminds:tenant-hierarchy:v1', 0)
  );

  if new.parent_tenant_ref = new.child_tenant_ref then
    raise exception using errcode = '23514', message = 'Tenant hierarchy cannot contain a self-link';
  end if;

  if new.status = 'active' then
    select status into v_parent_status
    from private.tenant_registry where tenant_ref = new.parent_tenant_ref;
    select status into v_child_status
    from private.tenant_registry where tenant_ref = new.child_tenant_ref;

    if v_parent_status is distinct from 'active'
      or v_child_status is distinct from 'active' then
      raise exception using errcode = '23514',
        message = 'Active hierarchy links require active verified tenants';
    end if;

    with recursive descendants(tenant_ref) as (
      select new.child_tenant_ref
      union
      select link.child_tenant_ref
      from private.tenant_hierarchy_links link
      join descendants node on link.parent_tenant_ref = node.tenant_ref
      where link.status = 'active'
        and link.link_id is distinct from new.link_id
    )
    select exists (
      select 1 from descendants where tenant_ref = new.parent_tenant_ref
    ) into v_cycle;

    if v_cycle then
      raise exception using errcode = '23514',
        message = 'Tenant hierarchy cycle rejected';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists tenant_hierarchy_cycle_guard on private.tenant_hierarchy_links;
create trigger tenant_hierarchy_cycle_guard
before insert or update of parent_tenant_ref, child_tenant_ref, status
on private.tenant_hierarchy_links
for each row execute function private.prevent_tenant_hierarchy_cycle();

-- A server-issued grant is specific to one tenant and one explicit scope.
-- include_descendants is permanently false; every active grant expires.
create table if not exists private.tenant_role_grants (
  grant_id uuid primary key default gen_random_uuid(),
  principal_ref text not null references private.learning_principal_refs(principal_ref) on delete cascade,
  tenant_ref text not null references private.tenant_registry(tenant_ref),
  role_key text not null check (role_key in (
    'learner','educator','tenant_admin','integration_admin','records_steward'
  )),
  scope_type text not null check (scope_type in ('tenant','course','class','learner','integration')),
  resource_refs text[] not null,
  include_descendants boolean not null default false check (include_descendants is false),
  capabilities text[] not null,
  status text not null default 'pending_verification'
    check (status in ('pending_verification','active','suspended','revoked','expired')),
  issuer_ref text not null check (
    issuer_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','failed')),
  verification_method text check (verification_method is null or verification_method in (
    'institutional_idp','signed_roster','verified_admin_invitation',
    'manual_review','trusted_service_registration'
  )),
  verification_ref text,
  verified_by_ref text,
  verified_at timestamptz,
  policy_version text not null check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  idempotency_key uuid not null,
  issued_at timestamptz not null default clock_timestamp(),
  valid_from timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint tenant_role_grant_scope_valid check (
    cardinality(resource_refs) > 0
    and array_position(resource_refs, null) is null
    and array_position(resource_refs, '') is null
    and array_position(resource_refs, '*') is null
    and array_to_string(resource_refs, '|') ~
      '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}(\|[A-Za-z0-9][A-Za-z0-9._:-]{2,159})*$'
    and (scope_type <> 'tenant' or resource_refs = array[tenant_ref])
  ),
  constraint tenant_role_grant_capability_shape check (
    cardinality(capabilities) > 0
    and array_position(capabilities, null) is null
    and array_position(capabilities, '') is null
    and array_position(capabilities, '*') is null
  ),
  constraint tenant_role_grant_capability_allowlist check (
    case role_key
      when 'learner' then capabilities <@ array[
        'learner.profile.read.self','learning.workspace.read.self',
        'learning.workspace.write.self','learning.evidence.read.self',
        'learning.evidence.export.self','learning.evidence.delete.request.self',
        'learning.consent.manage.self'
      ]::text[]
      when 'educator' then capabilities <@ array[
        'class.roster.read.assigned','class.assignment.manage.assigned',
        'learning.activity.assign.assigned','learning.work.review.assigned',
        'learning.evidence.read.assigned'
      ]::text[]
      when 'tenant_admin' then capabilities <@ array[
        'tenant.membership.read','tenant.membership.manage','tenant.policy.read',
        'tenant.integration.read','tenant.integration.manage','tenant.audit.read.metadata'
      ]::text[]
      when 'integration_admin' then capabilities <@ array[
        'tenant.integration.read','tenant.integration.manage'
      ]::text[]
      when 'records_steward' then capabilities <@ array[
        'learning.record.export.approve','learning.record.disclosure.review',
        'learning.record.correction.process','learning.record.deletion.process'
      ]::text[]
      else false
    end
  ),
  constraint tenant_role_grant_expiry_valid check (expires_at > valid_from),
  constraint tenant_role_grant_verification_complete check (
    verification_status <> 'verified'
    or (
      verification_method is not null
      and verification_ref IS NOT NULL AND verification_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
      and verified_by_ref IS NOT NULL AND verified_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
      and verified_at is not null
    )
  ),
  constraint active_tenant_role_grant_is_verified check (
    status <> 'active' or verification_status = 'verified'
  ),
  constraint tenant_role_grant_revocation_consistent check (
    (status = 'revoked' and revoked_at is not null)
    or (status <> 'revoked' and revoked_at is null)
  ),
  constraint tenant_role_grant_idempotency_unique unique (
    tenant_ref, principal_ref, idempotency_key
  )
);
create index if not exists tenant_role_grants_principal_scope_idx
  on private.tenant_role_grants(principal_ref, tenant_ref, status, expires_at);
create index if not exists tenant_role_grants_tenant_role_idx
  on private.tenant_role_grants(tenant_ref, role_key, status, expires_at);

create or replace function private.validate_active_tenant_role_grant()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_principal_status text;
  v_tenant_status text;
begin
  if new.status = 'active' then
    select status into v_principal_status
    from private.learning_principal_refs
    where principal_ref = new.principal_ref;
    select status into v_tenant_status
    from private.tenant_registry
    where tenant_ref = new.tenant_ref;

    if v_principal_status is distinct from 'active'
      or v_tenant_status is distinct from 'active'
      or new.verification_status <> 'verified'
      or new.verified_at is null
      or new.expires_at <= clock_timestamp()
      or new.valid_from > clock_timestamp() then
      raise exception using errcode = '23514',
        message = 'Active role grant requires active principal, active tenant, verified authority and current validity';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists tenant_role_grant_active_guard on private.tenant_role_grants;
create trigger tenant_role_grant_active_guard
before insert or update on private.tenant_role_grants
for each row execute function private.validate_active_tenant_role_grant();

-- A verified relationship is not a capability, membership, or consent.
-- This table intentionally contains no permission or purpose-decision fields.
create table if not exists private.learner_relationships (
  relationship_id uuid primary key default gen_random_uuid(),
  principal_ref text not null references private.learning_principal_refs(principal_ref) on delete cascade,
  learner_ref text not null references private.learning_principal_refs(principal_ref) on delete cascade,
  tenant_ref text references private.tenant_registry(tenant_ref),
  relationship_type text not null check (relationship_type in (
    'guardian_of','legally_authorized_representative_of','support_person_for'
  )),
  status text not null default 'pending_verification'
    check (status in ('pending_verification','verified','suspended','revoked','expired')),
  jurisdiction text not null check (char_length(btrim(jurisdiction)) between 2 and 120),
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','failed')),
  verification_method text check (verification_method is null or verification_method in (
    'trusted_verification_provider','institutional_review',
    'legal_authority_review','manual_review'
  )),
  verification_ref text,
  verified_by_ref text,
  verified_at timestamptz,
  policy_version text not null check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  valid_from timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint learner_relationship_distinct_principals check (principal_ref <> learner_ref),
  constraint learner_relationship_expiry_valid check (expires_at > valid_from),
  constraint learner_relationship_verification_complete check (
    verification_status <> 'verified'
    or (
      verification_method is not null
      and verification_ref IS NOT NULL AND verification_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
      and verified_by_ref IS NOT NULL AND verified_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
      and verified_at is not null
    )
  ),
  constraint verified_learner_relationship_is_verified check (
    status <> 'verified' or verification_status = 'verified'
  ),
  constraint learner_relationship_revocation_consistent check (
    (status = 'revoked' and revoked_at is not null)
    or (status <> 'revoked' and revoked_at is null)
  ),
  constraint learner_relationship_idempotency_unique unique (
    principal_ref, learner_ref, relationship_type, policy_version
  )
);
create index if not exists learner_relationships_learner_status_idx
  on private.learner_relationships(learner_ref, status, expires_at);
create index if not exists learner_relationships_principal_status_idx
  on private.learner_relationships(principal_ref, status, expires_at);

-- Minimal audit metadata only. No prompts, answers, emails, or raw identity IDs.
create or replace function private.validate_learner_relationship()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_principal_status text;
  v_learner_status text;
  v_tenant_status text;
begin
  if new.status = 'verified' then
    select status into v_principal_status
    from private.learning_principal_refs where principal_ref = new.principal_ref;
    select status into v_learner_status
    from private.learning_principal_refs where principal_ref = new.learner_ref;

    if v_principal_status is distinct from 'active'
      or v_learner_status is distinct from 'active' then
      raise exception using errcode = '23514',
        message = 'Verified learner relationship requires active principal references';
    end if;

    if new.tenant_ref is not null then
      select status into v_tenant_status
      from private.tenant_registry where tenant_ref = new.tenant_ref;
      if v_tenant_status is distinct from 'active' then
        raise exception using errcode = '23514',
          message = 'Verified learner relationship requires an active tenant when tenant-scoped';
      end if;
    end if;

    if new.verification_status <> 'verified'
      or new.verified_at is null
      or new.expires_at <= clock_timestamp()
      or new.valid_from > clock_timestamp() then
      raise exception using errcode = '23514',
        message = 'Verified learner relationship requires verified evidence and current validity';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists learner_relationship_verified_guard on private.learner_relationships;
create trigger learner_relationship_verified_guard
before insert or update on private.learner_relationships
for each row execute function private.validate_learner_relationship();

create table if not exists private.tenant_authority_events (
  event_id uuid primary key default gen_random_uuid(),
  tenant_ref text,
  actor_ref text,
  subject_ref text,
  object_ref text,
  action text not null check (action in (
    'principal_ref.created','tenant.created','tenant.status_changed',
    'tenant.hierarchy_linked','tenant.hierarchy_revoked',
    'role_grant.issued','role_grant.revoked',
    'learner_relationship.verified','learner_relationship.revoked'
  )),
  decision text not null check (decision in ('allowed','denied')),
  reason_code text not null check (reason_code ~ '^[a-z0-9][a-z0-9._-]{1,79}$'),
  correlation_ref text,
  created_at timestamptz not null default clock_timestamp(),
  constraint tenant_authority_event_tenant_ref_opaque check (
    tenant_ref is null or tenant_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  constraint tenant_authority_event_actor_ref_opaque check (
    actor_ref is null or actor_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  constraint tenant_authority_event_subject_ref_opaque check (
    subject_ref is null or subject_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  constraint tenant_authority_event_object_ref_opaque check (
    object_ref is null or object_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  ),
  constraint tenant_authority_event_correlation_ref_opaque check (
    correlation_ref is null or correlation_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
  )
);
create index if not exists tenant_authority_events_tenant_time_idx
  on private.tenant_authority_events(tenant_ref, created_at desc);
create index if not exists tenant_authority_events_actor_time_idx
  on private.tenant_authority_events(actor_ref, created_at desc);

create or replace function private.reject_tenant_authority_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  raise exception using errcode = '23514',
    message = 'Tenant authority audit events are append-only';
end;
$function$;

drop trigger if exists tenant_authority_events_append_only on private.tenant_authority_events;
create trigger tenant_authority_events_append_only
before update or delete on private.tenant_authority_events
for each row execute function private.reject_tenant_authority_event_mutation();

-- Defense in depth: all private tables are RLS-enabled and client-inaccessible.
-- Service role access is explicit. No anon/authenticated grants or policies.
alter table private.learning_principal_refs enable row level security;
alter table private.tenant_registry enable row level security;
alter table private.tenant_hierarchy_links enable row level security;
alter table private.tenant_role_grants enable row level security;
alter table private.learner_relationships enable row level security;
alter table private.tenant_authority_events enable row level security;

revoke all on table
  private.learning_principal_refs,
  private.tenant_registry,
  private.tenant_hierarchy_links,
  private.tenant_role_grants,
  private.learner_relationships,
  private.tenant_authority_events
from public, anon, authenticated;

grant select, insert, update on table
  private.learning_principal_refs,
  private.tenant_registry,
  private.tenant_hierarchy_links,
  private.tenant_role_grants,
  private.learner_relationships
to service_role;
grant select, insert on table private.tenant_authority_events to service_role;

revoke update, delete, truncate, references, trigger
  on table private.tenant_authority_events
  from service_role;

revoke all on function private.prevent_tenant_hierarchy_cycle() from public, anon, authenticated;
revoke all on function private.validate_active_tenant_role_grant() from public, anon, authenticated;
revoke all on function private.reject_tenant_authority_event_mutation() from public, anon, authenticated;
revoke all on function private.validate_learner_relationship() from public, anon, authenticated;
grant execute on function private.prevent_tenant_hierarchy_cycle() to service_role;
grant execute on function private.validate_active_tenant_role_grant() to service_role;
grant execute on function private.reject_tenant_authority_event_mutation() to service_role;
grant execute on function private.validate_learner_relationship() to service_role;
