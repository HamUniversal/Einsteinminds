-- Immutable R42 evidence-to-consent linkage.
-- Staging migration uses only the append-only consent ledger for historical
-- backfill. Every legacy event must have exactly one prior same-user decision
-- and that decision must be a valid self-grant for this evidence purpose.
-- Ambiguous, cross-user, withdrawn, future-dated or otherwise invalid history
-- is rejected; never infer provenance from the mutable assessment session.

do $migration$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'learning_evidence_events'
      and column_name = 'consent_event_id'
  ) then
    alter table public.learning_evidence_events
      add column consent_event_id uuid;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.learning_record_consent_events'::regclass
      and conname = 'learning_record_consent_id_user_unique'
  ) then
    alter table public.learning_record_consent_events
      add constraint learning_record_consent_id_user_unique unique (id, user_id);
  end if;

  -- Validate any pre-populated links before attempting a backfill.
  if exists (
    select 1
    from public.learning_evidence_events e
    left join public.learning_record_consent_events c
      on c.id = e.consent_event_id
     and c.user_id = e.user_id
    where e.consent_event_id is not null
      and (
        c.id is null
        or c.decision <> 'granted'
        or c.purpose <> 'longitudinal_learning_evidence'
        or c.actor_type <> 'self'
        or c.consent_policy_version <> 'r42-learning-record-v1'
        or c.eligibility_policy_version <> 'r42-eligibility-v1'
        or c.notice_sha256 !~ '^[a-f0-9]{64}$'
        or c.eligibility_reference_id is null
        or c.created_at > e.created_at
      )
  ) then
    raise exception
      'R42 evidence consent migration blocked: a pre-populated link is not a valid same-learner prior consent grant';
  end if;

  -- Do not infer from the mutable one-row-per-thread assessment session.
  -- An unlinked event is backfillable only when exactly one consent-ledger
  -- decision existed for that learner before the event was created.
  if exists (
    select 1
    from public.learning_evidence_events e
    where e.consent_event_id is null
      and (
        (select count(*)
         from public.learning_record_consent_events c
         where c.user_id = e.user_id
           and c.created_at <= e.created_at) <> 1
        or not exists (
          select 1
          from public.learning_record_consent_events c
          where c.user_id = e.user_id
            and c.created_at <= e.created_at
            and c.decision = 'granted'
            and c.purpose = 'longitudinal_learning_evidence'
            and c.actor_type = 'self'
            and c.consent_policy_version = 'r42-learning-record-v1'
            and c.eligibility_policy_version = 'r42-eligibility-v1'
            and c.notice_sha256 ~ '^[a-f0-9]{64}$'
            and c.eligibility_reference_id is not null
        )
      )
  ) then
    raise exception
      'R42 evidence consent migration blocked: each legacy event must have exactly one prior same-user qualifying grant; review ambiguous history manually';
  end if;

  update public.learning_evidence_events e
  set consent_event_id = c.id
  from public.learning_record_consent_events c
  where e.consent_event_id is null
    and c.user_id = e.user_id
    and c.created_at <= e.created_at
    and c.decision = 'granted'
    and c.purpose = 'longitudinal_learning_evidence'
    and c.actor_type = 'self'
    and c.consent_policy_version = 'r42-learning-record-v1'
    and c.eligibility_policy_version = 'r42-eligibility-v1'
    and c.notice_sha256 ~ '^[a-f0-9]{64}$'
    and c.eligibility_reference_id is not null;

  if exists (
    select 1 from public.learning_evidence_events
    where consent_event_id is null
  ) then
    raise exception
      'R42 evidence consent migration blocked: one or more evidence rows remain without an immutable consent reference';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.learning_evidence_events'::regclass
      and conname = 'learning_evidence_events_consent_event_user_fkey'
  ) then
    alter table public.learning_evidence_events
      add constraint learning_evidence_events_consent_event_user_fkey
      foreign key (consent_event_id, user_id)
      references public.learning_record_consent_events(id, user_id)
      on delete cascade;
  end if;
end
$migration$;

alter table public.learning_evidence_events
  alter column consent_event_id set not null;

create index if not exists learning_evidence_events_consent_event_idx
  on public.learning_evidence_events(consent_event_id, user_id);

-- Keep the deployed Agent compatible: the RPC signature is unchanged, but the
-- database completion now persists the session's exact consent event ID.
create or replace function public.complete_learning_assessment(
  p_user_id uuid,
  p_thread_id text,
  p_assessment_id uuid,
  p_lock_token uuid,
  p_outcome text,
  p_attempt_key text
)
returns table(event_id uuid, completed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.learning_assessment_sessions%rowtype;
  v_event_id uuid;
  v_existing_event public.learning_evidence_events%rowtype;
  v_independence text;
  v_independence_basis text;
  v_support_level text;
begin
  if p_outcome is null
    or p_outcome not in ('correct','partial','incorrect')
    or p_attempt_key is null
    or p_attempt_key !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'Invalid assessment completion input';
  end if;

  select * into v_session
  from public.learning_assessment_sessions
  where user_id = p_user_id
    and thread_id = p_thread_id
    and assessment_id = p_assessment_id
    and status = 'active'
    and request_lock_token = p_lock_token
    and request_lock_expires_at > clock_timestamp()
  for update;

  if not found then
    return;
  end if;

  -- Serialize against the server-side Auth metadata changes used by consent
  -- withdrawal and eligibility governance.
  perform 1
  from auth.users
  where id = v_session.user_id
  for update;

  -- The session is valid only while this exact grant remains the user's
  -- latest grant and the trusted server-managed eligibility metadata remains
  -- active. A withdrawn or superseded grant cannot produce evidence.
  if not exists (
    select 1
    from public.learning_record_consent_events consent_event
    join auth.users auth_user on auth_user.id = consent_event.user_id
    where consent_event.id = v_session.consent_event_id
      and consent_event.user_id = v_session.user_id
      and consent_event.actor_user_id = consent_event.user_id
      and consent_event.actor_type = 'self'
      and consent_event.decision = 'granted'
      and consent_event.purpose = 'longitudinal_learning_evidence'
      and consent_event.consent_policy_version = 'r42-learning-record-v1'
      and consent_event.notice_sha256 ~ '^[0-9a-fA-F]{64}$'
      and consent_event.eligibility_policy_version = 'r42-eligibility-v1'
      and consent_event.eligibility_reference_id is not null
      and consent_event.schema_version = 1
      and consent_event.event_sequence = (
        select latest.event_sequence
        from public.learning_record_consent_events latest
        where latest.user_id = v_session.user_id
        order by latest.event_sequence desc
        limit 1
      )
      and auth_user.raw_app_meta_data->>'account_type' in ('learner_minimum_age','adult_role_minimum_age')
      and auth_user.raw_app_meta_data->>'learning_record_eligibility_verified' = 'true'
      and auth_user.raw_app_meta_data->>'learning_record_eligibility_policy_version' = 'r42-eligibility-v1'
      and auth_user.raw_app_meta_data->>'learning_record_eligibility_reference' = consent_event.eligibility_reference_id::text
      and auth_user.raw_app_meta_data->>'learning_record_eligibility_verified_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$'
      and (auth_user.raw_app_meta_data->>'learning_record_eligibility_verified_at')::timestamptz <= clock_timestamp()
      and auth_user.raw_app_meta_data->>'learning_record_consent_blocked' is distinct from 'true'
      and coalesce(auth_user.raw_user_meta_data->>'account_type','') <> 'parent_managed_child'
      and coalesce(auth_user.raw_user_meta_data->>'age_band','') <> 'parent_managed'
  ) then
    return;
  end if;

  if v_session.support_seen then
    v_independence := 'supported';
    v_independence_basis := 'unknown';
    v_support_level := 'unknown';
  else
    v_independence := 'independent';
    v_independence_basis := 'server_assessment_lifecycle';
    v_support_level := 'none';
  end if;

  insert into public.learning_evidence_events (
    user_id, consent_event_id, thread_id, path_id, subject_area, concept_key, concept,
    event_type, outcome, independence, independence_basis, support_level,
    assessment_key, context_key, attempt_key, occurred_at, source, schema_version
  ) values (
    v_session.user_id, v_session.consent_event_id, v_session.thread_id, v_session.path_id,
    v_session.subject_area, v_session.concept_key, v_session.concept,
    'check_assessed', p_outcome, v_independence, v_independence_basis,
    v_support_level, v_session.assessment_key, v_session.context_key,
    p_attempt_key, clock_timestamp(), 'tutor_check', 1
  )
  on conflict (user_id, attempt_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select * into v_existing_event
    from public.learning_evidence_events
    where user_id = p_user_id and attempt_key = p_attempt_key;
    if not found
      or v_existing_event.consent_event_id is distinct from v_session.consent_event_id
      or v_existing_event.thread_id is distinct from v_session.thread_id
      or v_existing_event.subject_area is distinct from v_session.subject_area
      or v_existing_event.concept_key is distinct from v_session.concept_key
      or v_existing_event.outcome is distinct from p_outcome
      or v_existing_event.assessment_key is distinct from v_session.assessment_key
      or v_existing_event.context_key is distinct from v_session.context_key
      or v_existing_event.independence is distinct from v_independence
      or v_existing_event.independence_basis is distinct from v_independence_basis
      or v_existing_event.support_level is distinct from v_support_level
      or v_existing_event.source is distinct from 'tutor_check' then
      raise exception 'Assessment evidence idempotency conflict';
    end if;
    v_event_id := v_existing_event.id;
  end if;

  update public.learning_assessment_sessions
  set status = 'completed',
      answered_at = clock_timestamp(),
      updated_at = clock_timestamp(),
      request_lock_token = null,
      request_lock_expires_at = null
  where id = v_session.id
    and status = 'active'
    and request_lock_token = p_lock_token;

  if not found then
    raise exception 'Assessment completion state changed unexpectedly';
  end if;

  return query select v_event_id, true;
end;
$$;

revoke all on function public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)
  to service_role;

revoke all on function public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)
  to service_role;
