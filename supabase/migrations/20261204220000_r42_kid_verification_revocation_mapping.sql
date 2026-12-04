-- Persist the k-ID verification UUID on its owning session so signed Verification.Revoke events
-- can be mapped back to the correct learner without collecting age or identity evidence.
alter table public.kid_age_assurance_sessions
  add column if not exists verification_id uuid;

create unique index if not exists kid_age_assurance_sessions_verification_id_uidx
  on public.kid_age_assurance_sessions (verification_id)
  where verification_id is not null;
