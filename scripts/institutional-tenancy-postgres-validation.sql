-- Isolated PostgreSQL 17 tests for the R42 tenant authority foundation.
-- Run only after learning-record-postgres-validation.sql in the disposable CI DB.
\ir ../supabase/r42/institutional_tenancy.sql

set role service_role;

insert into private.learning_principal_refs(principal_ref, auth_user_id)
values
  ('principal:synthetic-learner-1','11111111-1111-4111-8111-111111111111'),
  ('principal:synthetic-guardian-1','22222222-2222-4222-8222-222222222222');

insert into private.tenant_registry(
  tenant_ref,tenant_type,display_name,status,jurisdiction,
  verification_status,verification_method,verification_ref,
  verified_by_ref,verified_at,policy_version
) values
  ('tenant:synthetic-district','district','Synthetic District','active','US-CA',
   'verified','manual_review','verification:district-1','issuer:review-service',clock_timestamp(),'1.0.0'),
  ('tenant:synthetic-school','school','Synthetic School','active','US-CA',
   'verified','manual_review','verification:school-1','issuer:review-service',clock_timestamp(),'1.0.0'),
  ('tenant:pending-school','school','Pending Synthetic School','pending_verification','US-CA',
   'pending',null,null,null,null,'1.0.0');

insert into private.tenant_hierarchy_links(parent_tenant_ref,child_tenant_ref,created_by_ref)
values ('tenant:synthetic-district','tenant:synthetic-school','principal:synthetic-guardian-1');

-- A reverse edge would close a cycle and must fail closed.
do $test$
begin
  begin
    insert into private.tenant_hierarchy_links(parent_tenant_ref,child_tenant_ref,created_by_ref)
    values ('tenant:synthetic-school','tenant:synthetic-district','principal:synthetic-guardian-1');
    raise exception 'Tenant hierarchy cycle unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end
$test$;

-- Active grants require a verified principal, active tenant, verified issuer
-- evidence, a role-compatible capability set, explicit scope and expiry.
insert into private.tenant_role_grants(
  principal_ref,tenant_ref,role_key,scope_type,resource_refs,capabilities,status,
  issuer_ref,verification_status,verification_method,verification_ref,verified_by_ref,
  verified_at,policy_version,idempotency_key,valid_from,expires_at
) values (
  'principal:synthetic-learner-1','tenant:synthetic-district','tenant_admin','tenant',
  array['tenant:synthetic-district'],
  array['tenant.membership.read','tenant.policy.read'],
  'active','issuer:grant-service','verified','manual_review',
  'verification:grant-1','issuer:review-service',clock_timestamp(),'1.0.0',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',clock_timestamp()-interval '1 minute',
  clock_timestamp()+interval '1 day'
);

-- A role cannot receive a capability outside its allowlist.
do $test$
begin
  begin
    insert into private.tenant_role_grants(
      principal_ref,tenant_ref,role_key,scope_type,resource_refs,capabilities,status,
      issuer_ref,verification_status,verification_method,verification_ref,verified_by_ref,
      verified_at,policy_version,idempotency_key,valid_from,expires_at
    ) values (
      'principal:synthetic-learner-1','tenant:synthetic-district','tenant_admin','tenant',
      array['tenant:synthetic-district'],array['learning.evidence.read.assigned'],
      'active','issuer:grant-service','verified','manual_review',
      'verification:bad-capability','issuer:review-service',clock_timestamp(),'1.0.0',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',clock_timestamp()-interval '1 minute',
      clock_timestamp()+interval '1 day'
    );
    raise exception 'Role-incompatible capability unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end
$test$;

-- No implicit descendant permission: a district grant does not create a
-- school grant, and a wildcard/descendant scope is structurally prohibited.
do $test$
begin
  if exists (
    select 1 from private.tenant_role_grants
    where principal_ref='principal:synthetic-learner-1'
      and tenant_ref='tenant:synthetic-school'
  ) then
    raise exception 'Parent tenant grant unexpectedly created child tenant access';
  end if;
  if exists (
    select 1 from private.tenant_role_grants
    where include_descendants is distinct from false
  ) then
    raise exception 'Descendant scope must remain disabled';
  end if;
end
$test$;

-- An active grant cannot target a tenant that has not passed verification.
do $test$
begin
  begin
    insert into private.tenant_role_grants(
      principal_ref,tenant_ref,role_key,scope_type,resource_refs,capabilities,status,
      issuer_ref,verification_status,verification_method,verification_ref,verified_by_ref,
      verified_at,policy_version,idempotency_key,valid_from,expires_at
    ) values (
      'principal:synthetic-learner-1','tenant:pending-school','learner','tenant',
      array['tenant:pending-school'],array['learning.workspace.read.self'],
      'active','issuer:grant-service','verified','manual_review',
      'verification:pending-tenant','issuer:review-service',clock_timestamp(),'1.0.0',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',clock_timestamp()-interval '1 minute',
      clock_timestamp()+interval '1 day'
    );
    raise exception 'Grant to an unverified tenant unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end
$test$;

-- A verified guardian relationship is only a relationship record. It does
-- not add a capability list, consent flag, or tenant membership.
insert into private.learner_relationships(
  principal_ref,learner_ref,tenant_ref,relationship_type,status,jurisdiction,
  verification_status,verification_method,verification_ref,verified_by_ref,
  verified_at,policy_version,valid_from,expires_at
) values (
  'principal:synthetic-guardian-1','principal:synthetic-learner-1',null,
  'guardian_of','verified','US-CA','verified','manual_review',
  'verification:guardian-1','issuer:review-service',clock_timestamp(),'1.0.0',
  clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 day'
);

insert into private.tenant_authority_events(
  tenant_ref,actor_ref,subject_ref,object_ref,action,decision,reason_code,correlation_ref
) values (
  'tenant:synthetic-district','principal:synthetic-guardian-1',
  'principal:synthetic-learner-1','grant:synthetic-1',
  'role_grant.issued','allowed','synthetic.test','correlation:synthetic-1'
);

reset role;

-- Every new table is protected by RLS and private-schema isolation.
do $test$
declare
  t text;
begin
  foreach t in array array[
    'private.learning_principal_refs',
    'private.tenant_registry',
    'private.tenant_hierarchy_links',
    'private.tenant_role_grants',
    'private.learner_relationships',
    'private.tenant_authority_events'
  ] loop
    if not coalesce((select relrowsecurity from pg_class where oid=t::regclass),false) then
      raise exception 'RLS is not enabled on %',t;
    end if;
    if has_table_privilege('anon',t,'SELECT')
      or has_table_privilege('anon',t,'INSERT')
      or has_table_privilege('authenticated',t,'SELECT')
      or has_table_privilege('authenticated',t,'INSERT') then
      raise exception 'Client role has direct access to %',t;
    end if;
  end loop;

  if has_schema_privilege('anon','private','USAGE')
    or has_schema_privilege('authenticated','private','USAGE') then
    raise exception 'Client role can access the private schema';
  end if;
  if not has_schema_privilege('service_role','private','USAGE') then
    raise exception 'Service role must have private schema usage';
  end if;

  if not has_table_privilege('service_role','private.tenant_registry','SELECT')
    or not has_table_privilege('service_role','private.tenant_registry','INSERT')
    or not has_table_privilege('service_role','private.tenant_registry','UPDATE')
    or has_table_privilege('service_role','private.tenant_registry','DELETE') then
    raise exception 'Tenant registry service grants are not least-privilege';
  end if;
  if not has_table_privilege('service_role','private.tenant_authority_events','SELECT')
    or not has_table_privilege('service_role','private.tenant_authority_events','INSERT')
    or has_table_privilege('service_role','private.tenant_authority_events','UPDATE')
    or has_table_privilege('service_role','private.tenant_authority_events','DELETE')
    or has_table_privilege('service_role','private.tenant_authority_events','TRUNCATE') then
    raise exception 'Tenant authority audit must be append-only for service role';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema='private' and table_name='learner_relationships'
      and column_name in ('capabilities','consent','consent_granted','permission')
  ) then
    raise exception 'Learner relationship must never contain permissions or consent';
  end if;
end
$test$;

-- Even the table owner cannot edit or delete audit events; the trigger is a
-- database invariant independent from role grants.
do $test$
begin
  begin
    update private.tenant_authority_events
    set reason_code='owner-tamper'
    where reason_code='synthetic.test';
    raise exception 'Audit event update unexpectedly succeeded';
  exception when check_violation then
    null;
  end;

  begin
    delete from private.tenant_authority_events
    where reason_code='synthetic.test';
    raise exception 'Audit event deletion unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end
$test$;

select 'PASS: private tenancy, role capability, hierarchy-cycle, learner relationship, RLS and append-only audit checks.' as result;
