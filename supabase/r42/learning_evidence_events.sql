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
    independence_basis in ('tutor_model_assessment','unknown')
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
    (independence = 'independent' and support_level = 'none' and independence_basis = 'tutor_model_assessment')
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
