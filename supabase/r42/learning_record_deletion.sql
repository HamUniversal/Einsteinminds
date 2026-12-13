-- R42 learning-record deletion RPC.
-- Source-tracked counterpart of the already-verified isolated-staging routine.
-- Scope is intentionally limited to R42 assessment sessions and evidence events.
-- Consent decisions remain append-only audit records.
create or replace function public.delete_learning_record(
  p_user_id uuid,
  p_idempotency_key uuid
)
returns table(
  deleted_evidence_events bigint,
  deleted_assessment_sessions bigint,
  consent_audit_retained boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_app_metadata jsonb;
  v_latest public.learning_record_consent_events%rowtype;
  v_existing public.learning_record_consent_events%rowtype;
  v_deleted_sessions bigint := 0;
  v_deleted_events bigint := 0;
begin
  if p_user_id is null or p_idempotency_key is null then
    raise exception 'A user and idempotency key are required';
  end if;

  -- Match the assessment-completion lock order: sessions, then Auth owner.
  perform 1
  from public.learning_assessment_sessions
  where user_id = p_user_id
  order by thread_id, id
  for update;

  select auth_user.raw_app_meta_data
  into v_app_metadata
  from auth.users as auth_user
  where auth_user.id = p_user_id
  for update;

  if not found then
    raise exception 'Learning-record owner not found';
  end if;

  if v_app_metadata->>'learning_record_consent_blocked' is distinct from 'true' then
    raise exception 'Learning-record access must be blocked before deletion';
  end if;

  select *
  into v_latest
  from public.learning_record_consent_events
  where user_id = p_user_id
  order by event_sequence desc
  limit 1
  for update;

  -- If consent is still granted, append exactly one withdrawal decision.
  -- Existing idempotency keys may be replayed only for the same withdrawal.
  if found and v_latest.decision = 'granted' then
    select *
    into v_existing
    from public.learning_record_consent_events
    where user_id = p_user_id
      and idempotency_key = p_idempotency_key;

    if found then
      if v_existing.decision <> 'withdrawn' then
        raise exception 'Idempotency key was already used for a different consent action';
      end if;
    else
      insert into public.learning_record_consent_events (
        user_id,
        actor_user_id,
        actor_type,
        decision,
        purpose,
        consent_policy_version,
        notice_sha256,
        eligibility_policy_version,
        eligibility_reference_id,
        idempotency_key,
        schema_version
      ) values (
        p_user_id,
        p_user_id,
        'self',
        'withdrawn',
        v_latest.purpose,
        v_latest.consent_policy_version,
        v_latest.notice_sha256,
        v_latest.eligibility_policy_version,
        v_latest.eligibility_reference_id,
        p_idempotency_key,
        v_latest.schema_version
      );
    end if;
  end if;

  delete from public.learning_assessment_sessions
  where user_id = p_user_id;
  get diagnostics v_deleted_sessions = row_count;

  delete from public.learning_evidence_events
  where user_id = p_user_id;
  get diagnostics v_deleted_events = row_count;

  return query
  select
    v_deleted_events,
    v_deleted_sessions,
    exists (
      select 1
      from public.learning_record_consent_events
      where user_id = p_user_id
    );
end;
$function$;

-- SECURITY DEFINER is safe only because direct browser execution is revoked.
revoke all on function public.delete_learning_record(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.delete_learning_record(uuid, uuid)
  to service_role;

comment on function public.delete_learning_record(uuid, uuid) is
  'R42 owner-requested deletion of assessment sessions and learning evidence only; appends consent withdrawal where needed, retains consent audit, and does not cover workspace, logs, exports, caches, backups, or processors.';
