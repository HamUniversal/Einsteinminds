-- R42: allow server-originated k-ID eligibility decisions and revocations.
-- Provider decisions are distinct from trusted reviewer decisions; they never impersonate a human reviewer.

alter table public.learning_record_eligibility_events
  drop constraint if exists learning_record_eligibility_events_event_type_check;

alter table public.learning_record_eligibility_events
  add constraint learning_record_eligibility_events_event_type_check
  check (event_type in ('requested','verified','rejected','revoked','provider_verified','provider_revoked'));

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
      and verification_method = 'independent_age_assurance'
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
