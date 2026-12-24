-- Run after scripts/test-tenant-authority-supabase-local.mjs.
do $test$
declare
  v_event_count integer;
begin
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'tenant.created' and decision = 'allowed'
      and reason_code = 'pending_verification'
  ) then
    raise exception 'Tenant provision was not audited';
  end if;
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'tenant.verify_denied' and reason_code = 'dual_control_required'
  ) then
    raise exception 'Dual-control denial was not audited';
  end if;
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'tenant.status_changed' and reason_code = 'tenant_verified'
  ) then
    raise exception 'Tenant verification was not audited';
  end if;
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'role_grant.issued' and decision = 'allowed'
  ) then
    raise exception 'Role grant issuance was not audited';
  end if;
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'capability.authorized' and decision = 'allowed'
  ) then
    raise exception 'Allowed capability decision was not audited';
  end if;
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'capability.denied' and decision = 'denied'
  ) then
    raise exception 'Denied capability decision was not audited';
  end if;
  if not exists (
    select 1 from private.tenant_authority_events
    where action = 'role_grant.revoked' and decision = 'allowed'
  ) then
    raise exception 'Role grant revocation was not audited';
  end if;

  select count(*) into v_event_count
  from private.tenant_authority_events
  where action in (
    'tenant.created','tenant.status_changed','role_grant.issued',
    'role_grant.revoked','capability.authorized','capability.denied'
  );
  if v_event_count < 6 then
    raise exception 'Authority audit journal is incomplete; found % relevant events', v_event_count;
  end if;

  if exists (
    select 1 from private.tenant_authority_events
    where coalesce(actor_ref, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       or coalesce(subject_ref, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ) then
    raise exception 'Raw Auth UUID leaked into the authority journal';
  end if;

  begin
    update private.tenant_authority_events
    set reason_code = 'tamper_attempt'
    where event_id = (select event_id from private.tenant_authority_events limit 1);
    raise exception 'Append-only authority journal unexpectedly allowed an update';
  exception when check_violation then
    null;
  end;
end
$test$;
