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
  constraint learning_assessment_sessions_user_thread_unique unique (user_id, thread_id),
  constraint learning_assessment_sessions_request_lock_pair check (
    (request_lock_token is null and request_lock_expires_at is null)
    or (request_lock_token is not null and request_lock_expires_at is not null)
  )
);
create index if not exists learning_assessment_sessions_active_idx
  on public.learning_assessment_sessions (user_id, thread_id, consent_event_id)
  where status = 'active';
alter table public.learning_assessment_sessions enable row level security;
revoke all on public.learning_assessment_sessions from public, anon, authenticated;
grant select, insert, update on public.learning_assessment_sessions to service_role;
revoke delete, truncate, references, trigger on public.learning_assessment_sessions from service_role;


-- Atomically verify the active request lease, append one evidence event, and
-- complete the assessment in a single transaction. Consent and eligibility
-- are revalidated under a lock on the Auth row to serialize with withdrawal.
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
    user_id, thread_id, path_id, subject_area, concept_key, concept,
    event_type, outcome, independence, independence_basis, support_level,
    assessment_key, context_key, attempt_key, occurred_at, source, schema_version
  ) values (
    v_session.user_id, v_session.thread_id, v_session.path_id,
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



-- Atomically issue or replace a pending question for one learner/thread.
-- The advisory transaction lock serializes the "no prior session" case; the
-- optional supersedes ID prevents a concurrent response from replacing a
-- different request's active assessment. Consent and eligibility are checked
-- again under the Auth row lock before the session is written.
create or replace function public.issue_learning_assessment(
  p_user_id uuid,
  p_thread_id text,
  p_assessment_id uuid,
  p_consent_event_id uuid,
  p_subject_area text,
  p_concept_key text,
  p_concept text,
  p_path_id text,
  p_question_sha256 text,
  p_assessment_key text,
  p_context_key text,
  p_support_seen boolean,
  p_supersedes_assessment_id uuid
)
returns table(issued boolean, assessment_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.learning_assessment_sessions%rowtype;
  v_has_session boolean;
begin
  if p_user_id is null
    or p_thread_id is null
    or char_length(p_thread_id) not between 1 and 128
    or p_assessment_id is null
    or p_consent_event_id is null
    or p_subject_area is null
    or p_subject_area not in (
      'mathematics','physics','chemistry','biology','earth-science','computer-science',
      'robotics-engineering','languages','history-civics','social-sciences','literature',
      'arts-design','economics-business','health-education','law-finance','vocational',
      'reading-literacy','interdisciplinary','unspecified'
    )
    or p_concept_key is null
    or char_length(p_concept_key) not between 1 and 160
    or p_concept is null
    or char_length(p_concept) not between 1 and 160
    or (p_path_id is not null and char_length(p_path_id) > 128)
    or p_question_sha256 is null
    or p_question_sha256 !~ '^[0-9a-fA-F]{64}$'
    or p_assessment_key is null
    or p_assessment_key !~ '^[0-9a-fA-F]{64}$'
    or p_context_key is null
    or p_context_key !~ '^[0-9a-fA-F]{64}$'
    or p_support_seen is null then
    raise exception 'Invalid assessment issuance input';
  end if;

  -- Serialize both initial session creation and subsequent replacements.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || '|' || p_thread_id, 0)
  );

  select * into v_session
  from public.learning_assessment_sessions
  where user_id = p_user_id and thread_id = p_thread_id
  for update;
  v_has_session := found;

  if v_has_session then
    if v_session.consent_event_id = p_consent_event_id then
      if v_session.status = 'active' then
        if p_supersedes_assessment_id is null
          or v_session.assessment_id is distinct from p_supersedes_assessment_id
          or v_session.request_lock_token is not null then
          return query select false, null::uuid;
          return;
        end if;
      elsif p_supersedes_assessment_id is not null
        and v_session.assessment_id is distinct from p_supersedes_assessment_id then
        return query select false, null::uuid;
        return;
      end if;
    elsif p_supersedes_assessment_id is not null then
      return query select false, null::uuid;
      return;
    end if;
  elsif p_supersedes_assessment_id is not null then
    return query select false, null::uuid;
    return;
  end if;

  -- Lock the Auth row so withdrawal / eligibility changes serialize with
  -- assessment issuance. This is the same lock order used by completion.
  perform 1 from auth.users where id = p_user_id for update;
  if not found then
    return query select false, null::uuid;
    return;
  end if;

  if not exists (
    select 1
    from public.learning_record_consent_events consent_event
    join auth.users auth_user on auth_user.id = consent_event.user_id
    where consent_event.id = p_consent_event_id
      and consent_event.user_id = p_user_id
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
        where latest.user_id = p_user_id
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
    return query select false, null::uuid;
    return;
  end if;

  if v_has_session then
    update public.learning_assessment_sessions
    set assessment_id = p_assessment_id,
        consent_event_id = p_consent_event_id,
        subject_area = p_subject_area,
        concept_key = p_concept_key,
        concept = p_concept,
        path_id = p_path_id,
        question_sha256 = p_question_sha256,
        assessment_key = p_assessment_key,
        context_key = p_context_key,
        support_seen = p_support_seen,
        status = 'active',
        request_lock_token = null,
        request_lock_expires_at = null,
        issued_at = clock_timestamp(),
        updated_at = clock_timestamp(),
        answered_at = null
    where id = v_session.id;
  else
    insert into public.learning_assessment_sessions (
      user_id, thread_id, assessment_id, consent_event_id, subject_area,
      concept_key, concept, path_id, question_sha256, assessment_key,
      context_key, support_seen, status, issued_at, updated_at, answered_at
    ) values (
      p_user_id, p_thread_id, p_assessment_id, p_consent_event_id, p_subject_area,
      p_concept_key, p_concept, p_path_id, p_question_sha256, p_assessment_key,
      p_context_key, p_support_seen, 'active', clock_timestamp(), clock_timestamp(), null
    );
  end if;

  return query select true, p_assessment_id;
end;
$$;

revoke all on function public.issue_learning_assessment(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid)
  from public, anon, authenticated;
grant execute on function public.issue_learning_assessment(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid)
  to service_role;


-- Owner-requested learning-record deletion.
-- Consent decisions remain append-only as the minimal authorization audit.
-- Lock assessment sessions before the Auth row to match the assessment RPC
-- lock order and avoid completion/issuance deadlocks.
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
as $$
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
        user_id, actor_user_id, actor_type, decision, purpose,
        consent_policy_version, notice_sha256, eligibility_policy_version,
        eligibility_reference_id, idempotency_key, schema_version
      ) values (
        p_user_id, p_user_id, 'self', 'withdrawn', v_latest.purpose,
        v_latest.consent_policy_version, v_latest.notice_sha256,
        v_latest.eligibility_policy_version, v_latest.eligibility_reference_id,
        p_idempotency_key, v_latest.schema_version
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
$$;

revoke all on function public.delete_learning_record(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.delete_learning_record(uuid, uuid)
  to service_role;


-- R42 trusted account-eligibility review audit. This table stores decisions and
-- opaque provider-reference hashes only; never store dates of birth or ID images.
create table if not exists public.learning_record_eligibility_events (
  id uuid primary key default gen_random_uuid(),
  event_sequence bigint generated always as identity unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('requested','verified','rejected','revoked')),
  requested_account_type text not null check (requested_account_type in ('learner_minimum_age','adult_role_minimum_age')),
  eligibility_policy_version text not null check (char_length(eligibility_policy_version) between 1 and 80),
  eligibility_reference_id uuid,
  verification_method text,
  jurisdiction_policy_reference text,
  verification_reference_sha256 text,
  reviewer_user_id uuid references auth.users(id),
  idempotency_key uuid not null unique,
  schema_version integer not null default 1 check (schema_version = 1),
  created_at timestamptz not null default now(),
  constraint learning_record_eligibility_verified_evidence_check check (
    (event_type = 'verified'
      and eligibility_reference_id is not null
      and verification_method = 'independent_age_assurance'
      and jurisdiction_policy_reference is not null
      and char_length(jurisdiction_policy_reference) between 3 and 128
      and verification_reference_sha256 ~ '^[0-9a-f]{64}$'
      and reviewer_user_id is not null)
    or
    (event_type <> 'verified'
      and eligibility_reference_id is null
      and verification_method is null
      and jurisdiction_policy_reference is null
      and verification_reference_sha256 is null
      and ((event_type = 'requested' and reviewer_user_id is null)
        or (event_type in ('rejected','revoked') and reviewer_user_id is not null)))
  )
);

create index if not exists learning_record_eligibility_events_user_sequence_idx
  on public.learning_record_eligibility_events (user_id, event_sequence desc);

alter table public.learning_record_eligibility_events enable row level security;
revoke all on table public.learning_record_eligibility_events from public, anon, authenticated;
grant select, insert on table public.learning_record_eligibility_events to service_role;
revoke update, delete, truncate, references, trigger on table public.learning_record_eligibility_events from service_role;

create or replace function public.reject_learning_record_eligibility_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Learning-record eligibility audit events are append-only';
end;
$$;

revoke all on function public.reject_learning_record_eligibility_event_mutation() from public, anon, authenticated, service_role;

drop trigger if exists learning_record_eligibility_events_append_only
  on public.learning_record_eligibility_events;
create trigger learning_record_eligibility_events_append_only
  before update or delete on public.learning_record_eligibility_events
  for each row execute function public.reject_learning_record_eligibility_event_mutation();
