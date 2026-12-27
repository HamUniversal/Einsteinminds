-- Production GEA candidate migration 20261224112108.
-- Derived from reviewed source module: supabase/r42/tenant_assigned_evidence_read.sql
-- Source Git blob SHA-1: c95ed0c8ee9459fc7389806083c0e82a3a8c63f8
-- Additive schema and RPC foundation only. No tenant/learner records or feature flags are enabled.
-- Learner capture remains disabled; no Edge Functions are deployed by this migration.

begin;

create or replace function public.resolve_tenant_assigned_evidence_sources_v1(
  p_actor_user_id uuid,
  p_tenant_ref text,
  p_learner_ref text,
  p_limit integer default 50
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_authority jsonb;
  v_source_user_id uuid;
  v_events jsonb;
begin
  if p_actor_user_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    or p_learner_ref is null
    or p_learner_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    or p_limit is null
    or p_limit < 1
    or p_limit > 50 then
    return jsonb_build_object('ok', false, 'reason_code', 'invalid_request');
  end if;

  -- Check the authenticated educator/admin against the exact pseudonymous
  -- learner in this tenant before resolving or revealing any source references.
  v_authority := public.authorize_tenant_capability_v1(
    p_actor_user_id,
    p_tenant_ref,
    'learning.evidence.read.assigned',
    'learner',
    p_learner_ref,
    'tenant-evidence-read:' || replace(pg_catalog.gen_random_uuid()::text, '-', '')
  );

  if coalesce((v_authority->>'allowed')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'reason_code', 'learner_not_assigned');
  end if;

  select i.auth_user_id
    into v_source_user_id
  from private.learning_evidence_identity_refs i
  where i.tenant_ref = p_tenant_ref
    and i.learner_ref = p_learner_ref
    and i.purpose_id = 'universal-learning-evidence'
    and i.status = 'active';

  if not found then
    return jsonb_build_object('ok', true, 'found', false, 'events', '[]'::jsonb);
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'eventId', page.id,
        'occurredAt', page.occurred_at
      )
      order by page.occurred_at desc, page.id desc
    ),
    '[]'::jsonb
  )
  into v_events
  from (
    select e.id, e.occurred_at
    from public.learning_evidence_events e
    where e.user_id = v_source_user_id
    order by e.occurred_at desc, e.id desc
    limit p_limit
  ) page;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sourceUserId', v_source_user_id,
    'events', v_events
  );
end;
$function$;

revoke all on function public.resolve_tenant_assigned_evidence_sources_v1(uuid,text,text,integer)
  from public, anon, authenticated;
grant execute on function public.resolve_tenant_assigned_evidence_sources_v1(uuid,text,text,integer)
  to service_role;

commit;
