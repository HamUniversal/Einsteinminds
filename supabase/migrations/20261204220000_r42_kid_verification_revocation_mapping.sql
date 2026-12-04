-- Persist verification UUIDs and provider revocations, including out-of-order delivery.
alter table public.kid_age_assurance_sessions
  add column if not exists verification_id uuid;

create unique index if not exists kid_age_assurance_sessions_verification_id_uidx
  on public.kid_age_assurance_sessions (verification_id)
  where verification_id is not null;

create table if not exists public.kid_age_assurance_revocations (
  verification_id uuid primary key,
  reason text not null check (char_length(reason) between 1 and 80),
  received_at timestamptz not null default now()
);

alter table public.kid_age_assurance_revocations enable row level security;
revoke all on public.kid_age_assurance_revocations from public, anon, authenticated;
revoke all on public.kid_age_assurance_revocations from service_role;
grant select, insert on public.kid_age_assurance_revocations to service_role;

comment on table public.kid_age_assurance_revocations is
  'Service-only k-ID verification revocations, retained even when the revoke webhook arrives before the matching session mapping.';

-- Keep the provider evidence type accurate: an end-to-end learner VPC/age-gate
-- session is not mislabeled as an independent adult age-verification proof.
alter table public.learning_record_eligibility_events
  drop constraint if exists learning_record_eligibility_verified_evidence_check;

alter table public.learning_record_eligibility_events
  add constraint learning_record_eligibility_verified_evidence_check check (
    (
      event_type = 'verified'
      and eligibility_reference_id is not null
      and verification_method = 'independent_age_assurance'
      and jurisdiction_policy_reference is not null
      and char_length(jurisdiction_policy_reference) between 3 and 128
      and verification_reference_sha256 ~ '^[0-9a-f]{64}$'
      and reviewer_user_id is not null
    )
    or
    (
      event_type = 'provider_verified'
      and eligibility_reference_id is not null
      and verification_method in ('independent_age_assurance','k_id_vpc_age_gate','k_id_age_gate_session')
      and jurisdiction_policy_reference is not null
      and char_length(jurisdiction_policy_reference) between 3 and 128
      and verification_reference_sha256 ~ '^[0-9a-f]{64}$'
      and reviewer_user_id is null
    )
    or
    (
      event_type in ('requested','provider_revoked')
      and eligibility_reference_id is null
      and verification_method is null
      and jurisdiction_policy_reference is null
      and verification_reference_sha256 is null
      and reviewer_user_id is null
    )
    or
    (
      event_type in ('rejected','revoked')
      and eligibility_reference_id is null
      and verification_method is null
      and jurisdiction_policy_reference is null
      and verification_reference_sha256 is null
      and reviewer_user_id is not null
    )
  );
