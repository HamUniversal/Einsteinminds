-- Persist verification UUIDs and provider revocations, including out-of-order delivery.
alter table public.kid_age_assurance_sessions
  add column if not exists verification_id uuid;

create unique index if not exists kid_age_assurance_sessions_verification_id_uidx
  on public.kid_age_assurance_sessions (verification_id)
  where verification_id is not null;

create table if not exists public.kid_age_assurance_revocations (
  verification_id uuid primary key,
  reason text not null check (reason in ('fraudulent-activity-detected','provider-reported-error')),
  received_at timestamptz not null default now()
);

alter table public.kid_age_assurance_revocations enable row level security;
revoke all on public.kid_age_assurance_revocations from public, anon, authenticated;
revoke all on public.kid_age_assurance_revocations from service_role;
grant select, insert on public.kid_age_assurance_revocations to service_role;

comment on table public.kid_age_assurance_revocations is
  'Service-only k-ID verification revocations, retained even when the revoke webhook arrives before the matching session mapping.';
