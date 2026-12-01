-- R42.1 preview-only schema proposal. Apply only to the isolated Supabase preview branch.
create table if not exists public.learning_evidence_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thread_id text not null check (char_length(thread_id) between 1 and 128),
  path_id text check (path_id is null or char_length(path_id) <= 128),
  subject_area text not null check (subject_area in (
    'mathematics','physics','chemistry','biology','earth-science','computer-science',
    'robotics-engineering','languages','history-civics','social-sciences','literature',
    'arts-design','economics-business','health-education','law-finance','vocational',
    'reading-literacy','interdisciplinary','unspecified'
  )),
  concept_key text not null check (char_length(concept_key) between 1 and 160),
  concept text not null check (char_length(concept) between 1 and 160),
  event_type text not null check (event_type in (
    'check_assessed','diagnostic_item_assessed','review_attempt_assessed',
    'transfer_check_assessed','learner_output_assessed'
  )),
  outcome text not null check (outcome in ('correct','partial','incorrect')),
  independence text not null check (independence in ('independent','supported','unknown')),
  independence_basis text not null default 'unknown' check (
    independence_basis in ('tutor_model_assessment','server_assessment_lifecycle','unknown')
  ),
  support_level text not null check (support_level in ('none','cue','hint','scaffold','worked_example','full_solution','unknown')),
  assessment_key text not null check (char_length(assessment_key) between 1 and 128),
  context_key text check (context_key is null or char_length(context_key) <= 128),
  attempt_key text not null check (char_length(attempt_key) between 1 and 128),
  occurred_at timestamptz not null default now(),
  source text not null check (source in ('tutor_check','diagnostic','review','transfer','learner_output')),
  schema_version integer not null default 1 check (schema_version = 1),
  evidence_note text check (evidence_note is null or char_length(evidence_note) <= 240),
  created_at timestamptz not null default now(),
  constraint learning_evidence_events_attempt_unique unique (user_id, attempt_key),
  constraint learning_evidence_events_independent_no_support check (
    independence <> 'independent' or support_level = 'none'
  ),
  constraint learning_evidence_events_independence_basis_consistent check (
    (independence = 'independent' and support_level = 'none' and independence_basis in ('tutor_model_assessment','server_assessment_lifecycle'))
    or (independence <> 'independent' and independence_basis = 'unknown')
  )
);
create index if not exists learning_evidence_events_user_subject_concept_time_idx
  on public.learning_evidence_events (user_id, subject_area, concept_key, occurred_at desc);
create index if not exists learning_evidence_events_user_time_idx
  on public.learning_evidence_events (user_id, occurred_at desc);
create index if not exists learning_evidence_events_user_created_idx
  on public.learning_evidence_events (user_id, created_at desc, id desc);
alter table public.learning_evidence_events enable row level security;
drop policy if exists learning_evidence_events_select_own on public.learning_evidence_events;
create policy learning_evidence_events_select_own
  on public.learning_evidence_events for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.learning_evidence_events from public, anon, authenticated;
grant select on public.learning_evidence_events to authenticated;
revoke insert, update, delete on public.learning_evidence_events from public, anon, authenticated;
grant select, insert on public.learning_evidence_events to service_role;
revoke update, delete, truncate, references, trigger on public.learning_evidence_events from service_role;


-- Consent is a separate purpose and an append-only decision ledger.
-- It is never directly accessible to anon/authenticated clients.
create table if not exists public.learning_record_consent_events (
  id uuid primary key default gen_random_uuid(),
  event_sequence bigint generated always as identity unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  actor_type text not null check (actor_type = 'self'),
  decision text not null check (decision in ('granted','withdrawn')),
  purpose text not null check (purpose = 'longitudinal_learning_evidence'),
  consent_policy_version text not null check (char_length(consent_policy_version) between 1 and 80),
  notice_sha256 text not null check (notice_sha256 ~ '^[0-9a-fA-F]{64}$'),
  eligibility_policy_version text not null check (char_length(eligibility_policy_version) between 1 and 80),
  eligibility_reference_id uuid,
  idempotency_key uuid not null,
  schema_version integer not null default 1 check (schema_version = 1),
  created_at timestamptz not null default now(),
  constraint learning_record_consent_actor_is_owner check (actor_user_id = user_id),
  constraint learning_record_consent_grant_has_eligibility check (
    decision <> 'granted' or eligibility_reference_id is not null
  ),
  constraint learning_record_consent_idempotency_unique unique (user_id, idempotency_key)
);
create index if not exists learning_record_consent_events_latest_idx
  on public.learning_record_consent_events (user_id, event_sequence desc);
-- Identity sequence access is server-only, matching the table's service-role insert path.
revoke all on sequence public.learning_record_consent_events_event_sequence_seq from public, anon, authenticated;
grant usage on sequence public.learning_record_consent_events_event_sequence_seq to service_role;
alter table public.learning_record_consent_events enable row level security;
revoke all on public.learning_record_consent_events from public, anon, authenticated;
grant select, insert on public.learning_record_consent_events to service_role;
revoke update, delete, truncate, references, trigger on public.learning_record_consent_events from service_role;


-- Server-only current assessment state. This records only an opaque question
-- fingerprint and the support sequence; it never stores tutor question text or
-- learner response text. A new assessment replaces the current state for the
-- same user/thread. Final outcomes are written separately to the append-only
-- learning_evidence_events table.
create table if not exists public.learning_assessment_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thread_id text not null check (char_length(thread_id) between 1 and 128),
  assessment_id uuid not null unique,
  consent_event_id uuid not null references public.learning_record_consent_events(id) on delete cascade,
  subject_area text not null check (subject_area in (
    'mathematics','physics','chemistry','biology','earth-science','computer-science',
    'robotics-engineering','languages','history-civics','social-sciences','literature',
    'arts-design','economics-business','health-education','law-finance','vocational',
    'reading-literacy','interdisciplinary','unspecified'
  )),
  concept_key text not null check (char_length(concept_key) between 1 and 160),
  concept text not null check (char_length(concept) between 1 and 160),
  path_id text check (path_id is null or char_length(path_id) <= 128),
  question_sha256 text not null check (question_sha256 ~ '^[0-9a-fA-F]{64}$'),
  assessment_key text not null check (assessment_key ~ '^[0-9a-fA-F]{64}$'),
  context_key text not null check (context_key ~ '^[0-9a-fA-F]{64}$'),
  support_seen boolean not null default false,
  status text not null default 'active' check (status in ('active','completed','superseded')),
  request_lock_token uuid,
  request_lock_expires_at timestamptz,
  issued_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  answered_at timestamptz,
  constraint learning_assessment_sessions_user_thread_unique unique (user_id, thread_id)
);
create index if not exists learning_assessment_sessions_active_idx
  on public.learning_assessment_sessions (user_id, thread_id, consent_event_id)
  where status = 'active';
alter table public.learning_assessment_sessions enable row level security;
revoke all on public.learning_assessment_sessions from public, anon, authenticated;
grant select, insert, update on public.learning_assessment_sessions to service_role;
revoke delete, truncate, references, trigger on public.learning_assessment_sessions from service_role;


-- Atomically verify the active request lease, append one evidence event, and
-- complete the assessment. This prevents a request whose lease expired or was
-- replaced from writing an independent result after a competing tutor turn.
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
set search_path = pg_catalog, public
as $$
declare
  v_session public.learning_assessment_sessions%rowtype;
  v_event_id uuid;
  v_existing_event public.learning_evidence_events%rowtype;
  v_independence text;
  v_support_level text;
begin
  if p_outcome is null
    or p_outcome not in ('correct','partial','incorrect')
    or p_attempt_key is null
    or p_attempt_key !~ '^[0-9a-fA-F]{64}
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

  -- Lock Auth metadata so a concurrent consent withdrawal/eligibility update
  -- is serialized before or after this evidence transaction.
  perform 1 from auth.users where id = v_session.user_id for update;

  -- Revalidate the exact same active consent grant inside the evidence
  -- transaction, closing the withdraw-after-Edge-Function-check race.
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
      and consent_event.eligibility_policy_version = 'r42-eligibility-v1'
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
      and auth_user.raw_app_meta_data->>'learning_record_consent_blocked' is distinct from 'true'
      and coalesce(auth_user.raw_user_meta_data->>'account_type','') <> 'parent_managed_child'
      and coalesce(auth_user.raw_user_meta_data->>'age_band','') <> 'parent_managed'
  ) then
    return;
  end if;

  if v_session.support_seen then
    v_independence := 'supported';
    v_support_level := 'unknown';
  else
    v_independence := 'independent';
    v_support_level := 'none';
  end if;

  insert into public.learning_evidence_events (
    user_id, thread_id, path_id, subject_area, concept_key, concept,
    event_type, outcome, independence, independence_basis, support_level, assessment_key,
    context_key, attempt_key, occurred_at, source, schema_version
  ) values (
    v_session.user_id, v_session.thread_id, v_session.path_id,
    v_session.subject_area, v_session.concept_key, v_session.concept,
    'check_assessed', p_outcome, v_independence,
    case when v_independence = 'independent' then 'server_assessment_lifecycle' else 'unknown' end,
    v_support_level,
    v_session.assessment_key, v_session.context_key, p_attempt_key,
    clock_timestamp(), 'tutor_check', 1
  )
  on conflict (user_id, attempt_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select * into v_existing_event
    from public.learning_evidence_events
    where user_id = p_user_id and attempt_key = p_attempt_key;
    if not found
      or v_existing_event.outcome is distinct from p_outcome
      or v_existing_event.assessment_key is distinct from v_session.assessment_key
      or v_existing_event.context_key is distinct from v_session.context_key
      or v_existing_event.independence is distinct from v_independence
      or v_existing_event.independence_basis is distinct from
        case when v_independence = 'independent' then 'server_assessment_lifecycle' else 'unknown' end
      or v_existing_event.support_level is distinct from v_support_level then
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
 then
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

  if v_session.support_seen then
    v_independence := 'supported';
    v_support_level := 'unknown';
  else
    v_independence := 'independent';
    v_support_level := 'none';
  end if;

  insert into public.learning_evidence_events (
    user_id, thread_id, path_id, subject_area, concept_key, concept,
    event_type, outcome, independence, support_level, assessment_key,
    context_key, attempt_key, occurred_at, source, schema_version
  ) values (
    v_session.user_id, v_session.thread_id, v_session.path_id,
    v_session.subject_area, v_session.concept_key, v_session.concept,
    'check_assessed', p_outcome, v_independence, v_support_level,
    v_session.assessment_key, v_session.context_key, p_attempt_key,
    clock_timestamp(), 'tutor_check', 1
  )
  on conflict (user_id, attempt_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select id into v_event_id
    from public.learning_evidence_events
    where user_id = p_user_id and attempt_key = p_attempt_key;
    if not found then
      raise exception 'Assessment evidence idempotency check failed';
    end if;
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

      and auth_user.raw_app_meta_data->>'learning_record_consent_blocked' is distinct from 'true'
      and coalesce(auth_user.raw_user_meta_data->>'account_type','') <> 'parent_managed_child'
      and coalesce(auth_user.raw_user_meta_data->>'age_band','') <> 'parent_managed'
  ) then
    return;
  end if;

  if v_session.support_seen then
    v_independence := 'supported';
    v_support_level := 'unknown';
  else
    v_independence := 'independent';
    v_support_level := 'none';
  end if;

  insert into public.learning_evidence_events (
    user_id, thread_id, path_id, subject_area, concept_key, concept,
    event_type, outcome, independence, support_level, assessment_key,
    context_key, attempt_key, occurred_at, source, schema_version
  ) values (
    v_session.user_id, v_session.thread_id, v_session.path_id,
    v_session.subject_area, v_session.concept_key, v_session.concept,
    'check_assessed', p_outcome, v_independence, v_support_level,
    v_session.assessment_key, v_session.context_key, p_attempt_key,
    clock_timestamp(), 'tutor_check', 1
  )
  on conflict (user_id, attempt_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select * into v_existing_event
    from public.learning_evidence_events
    where user_id = p_user_id and attempt_key = p_attempt_key;
    if not found
      or v_existing_event.outcome is distinct from p_outcome
      or v_existing_event.assessment_key is distinct from v_session.assessment_key
      or v_existing_event.context_key is distinct from v_session.context_key
      or v_existing_event.independence is distinct from v_independence
      or v_existing_event.support_level is distinct from v_support_level then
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
 then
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

  if v_session.support_seen then
    v_independence := 'supported';
    v_support_level := 'unknown';
  else
    v_independence := 'independent';
    v_support_level := 'none';
  end if;

  insert into public.learning_evidence_events (
    user_id, thread_id, path_id, subject_area, concept_key, concept,
    event_type, outcome, independence, support_level, assessment_key,
    context_key, attempt_key, occurred_at, source, schema_version
  ) values (
    v_session.user_id, v_session.thread_id, v_session.path_id,
    v_session.subject_area, v_session.concept_key, v_session.concept,
    'check_assessed', p_outcome, v_independence, v_support_level,
    v_session.assessment_key, v_session.context_key, p_attempt_key,
    clock_timestamp(), 'tutor_check', 1
  )
  on conflict (user_id, attempt_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select id into v_event_id
    from public.learning_evidence_events
    where user_id = p_user_id and attempt_key = p_attempt_key;
    if not found then
      raise exception 'Assessment evidence idempotency check failed';
    end if;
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
