-- R42 k-ID age assurance integration (staging-first).
-- Persist only opaque provider IDs, coarse age category and workflow status.
-- Never store a date of birth, ID document, image, biometric template or raw webhook.

create table if not exists public.kid_age_assurance_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  widget_id uuid not null unique,
  widget_url text not null,
  session_id uuid unique,
  jurisdiction text not null check (jurisdiction ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?  status text not null default 'created'
    check (status in ('created','pending','in_challenge','completed','prohibited','failed','expired','revoked','refresh_required','incomplete')),
  age_status text
    check (age_status is null or age_status in ('LEGAL_ADULT','DIGITAL_YOUTH','DIGITAL_MINOR')),
  guardian_flow_status text not null default 'unknown'
    check (guardian_flow_status in ('unknown','awaiting','approved','denied','not_required','completed')),
  last_provider_event_type text,
  last_provider_event_status text,
  last_provider_poll_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index if not exists kid_age_assurance_sessions_user_created_idx
  on public.kid_age_assurance_sessions (user_id, created_at desc);

create table if not exists public.kid_age_assurance_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_event_id uuid not null,
  event_type text not null,
  provider_status text not null default '',
  widget_id uuid,
  session_id uuid,
  received_at timestamptz not null default now(),
  unique (event_type, provider_event_id, provider_status)
);

create index if not exists kid_age_assurance_events_user_received_idx
  on public.kid_age_assurance_events (user_id, received_at desc);

alter table public.kid_age_assurance_sessions enable row level security;
alter table public.kid_age_assurance_events enable row level security;

revoke all on public.kid_age_assurance_sessions from public, anon, authenticated;
revoke all on public.kid_age_assurance_events from public, anon, authenticated;
revoke all on public.kid_age_assurance_sessions from service_role;
revoke all on public.kid_age_assurance_events from service_role;

grant select, insert, update, delete on public.kid_age_assurance_sessions to service_role;
grant select, insert on public.kid_age_assurance_events to service_role;
grant usage, select on sequence public.kid_age_assurance_events_id_seq to service_role;

comment on table public.kid_age_assurance_sessions is
  'Server-only k-ID widget/session state. No DOB, ID evidence, biometrics or raw provider payloads.';
comment on table public.kid_age_assurance_events is
  'Append-only minimal k-ID webhook audit. Only opaque event/session/widget UUIDs and coarse event status are stored.';
),
  age_assurance_required boolean not null default false,
  age_assurance_challenge_verified boolean not null default false,
  jurisdiction_policy_reference text not null,
  status text not null default 'created'
    check (status in ('created','pending','in_challenge','completed','prohibited','failed','expired','revoked','refresh_required','incomplete')),
  age_status text
    check (age_status is null or age_status in ('LEGAL_ADULT','DIGITAL_YOUTH','DIGITAL_MINOR')),
  guardian_flow_status text not null default 'unknown'
    check (guardian_flow_status in ('unknown','awaiting','approved','denied','not_required','completed')),
  last_provider_event_type text,
  last_provider_event_status text,
  last_provider_poll_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index if not exists kid_age_assurance_sessions_user_created_idx
  on public.kid_age_assurance_sessions (user_id, created_at desc);

create table if not exists public.kid_age_assurance_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_event_id uuid not null,
  event_type text not null,
  provider_status text not null default '',
  widget_id uuid,
  session_id uuid,
  received_at timestamptz not null default now(),
  unique (event_type, provider_event_id, provider_status)
);

create index if not exists kid_age_assurance_events_user_received_idx
  on public.kid_age_assurance_events (user_id, received_at desc);

alter table public.kid_age_assurance_sessions enable row level security;
alter table public.kid_age_assurance_events enable row level security;

revoke all on public.kid_age_assurance_sessions from public, anon, authenticated;
revoke all on public.kid_age_assurance_events from public, anon, authenticated;
revoke all on public.kid_age_assurance_sessions from service_role;
revoke all on public.kid_age_assurance_events from service_role;

grant select, insert, update, delete on public.kid_age_assurance_sessions to service_role;
grant select, insert on public.kid_age_assurance_events to service_role;
grant usage, select on sequence public.kid_age_assurance_events_id_seq to service_role;

comment on table public.kid_age_assurance_sessions is
  'Server-only k-ID widget/session state. No DOB, ID evidence, biometrics or raw provider payloads.';
comment on table public.kid_age_assurance_events is
  'Append-only minimal k-ID webhook audit. Only opaque event/session/widget UUIDs and coarse event status are stored.';
