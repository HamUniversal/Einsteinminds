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
revoke all on sequence public.learning_record_eligibility_events_event_sequence_seq from public, anon, authenticated;
grant usage on sequence public.learning_record_eligibility_events_event_sequence_seq to service_role;


alter table public.learning_record_eligibility_events enable row level security;
revoke all on table public.learning_record_eligibility_events from public, anon, authenticated;
grant select, insert on table public.learning_record_eligibility_events to service_role;
revoke update, delete, truncate, references, trigger on table public.learning_record_eligibility_events from service_role;
