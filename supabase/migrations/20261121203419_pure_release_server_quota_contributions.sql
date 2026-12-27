
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.ask_usage_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null,
  prompts_used integer not null default 0 check (prompts_used >= 0 and prompts_used <= 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);
alter table private.ask_usage_daily enable row level security;
revoke all on private.ask_usage_daily from public, anon, authenticated;
grant select, insert, update on private.ask_usage_daily to service_role;

create or replace function public.consume_ask_quota(
  p_user_id uuid,
  p_usage_date date,
  p_limit integer default 20
)
returns table(allowed boolean, used integer)
language plpgsql
security invoker
set search_path = pg_catalog, private
as $$
declare
  v_used integer;
begin
  if p_user_id is null or p_usage_date is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid_quota_arguments';
  end if;

  insert into private.ask_usage_daily(user_id, usage_date, prompts_used, updated_at)
  values (p_user_id, p_usage_date, 1, now())
  on conflict (user_id, usage_date)
  do update set
    prompts_used = private.ask_usage_daily.prompts_used + 1,
    updated_at = now()
  where private.ask_usage_daily.prompts_used < p_limit
  returning prompts_used into v_used;

  if found then
    return query select true, v_used;
  else
    select prompts_used into v_used
    from private.ask_usage_daily
    where user_id = p_user_id and usage_date = p_usage_date;
    return query select false, coalesce(v_used, p_limit);
  end if;
end;
$$;

revoke all on function public.consume_ask_quota(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.consume_ask_quota(uuid, date, integer) to service_role;

create table if not exists public.user_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_key text not null check (plan_key in ('free','pro','enterprise')),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly','yearly','custom')),
  status text not null default 'active' check (status in ('active','paused','revoked','expired')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  source text not null default 'admin_grant' check (source in ('admin_grant','enterprise_contract','system')),
  note text,
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.user_entitlements enable row level security;
revoke all on public.user_entitlements from public, anon, authenticated;
grant select, insert, update, delete on public.user_entitlements to service_role;

create table if not exists public.resource_contribution_submissions (
  id uuid primary key default gen_random_uuid(),
  contributor_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 180),
  status text not null default 'pending' check (status in ('pending','in_review','accepted','needs_changes','rejected')),
  records jsonb not null check (jsonb_typeof(records) = 'array' and jsonb_array_length(records) between 1 and 1500),
  record_count integer not null check (record_count between 1 and 1500),
  note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists resource_contribution_submissions_contributor_created_idx
  on public.resource_contribution_submissions(contributor_id, created_at desc);
create index if not exists resource_contribution_submissions_status_created_idx
  on public.resource_contribution_submissions(status, created_at asc);
alter table public.resource_contribution_submissions enable row level security;
revoke all on public.resource_contribution_submissions from public, anon, authenticated;
grant select, insert, update, delete on public.resource_contribution_submissions to service_role;

create table if not exists public.resource_contribution_audit (
  id bigint generated always as identity primary key,
  submission_id uuid references public.resource_contribution_submissions(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('submitted','review_started','accepted','needs_changes','rejected','undo')),
  note text,
  affected_count integer not null default 0 check (affected_count >= 0),
  created_at timestamptz not null default now()
);
alter table public.resource_contribution_audit enable row level security;
revoke all on public.resource_contribution_audit from public, anon, authenticated;
grant select, insert on public.resource_contribution_audit to service_role;

create table if not exists public.provider_directory_submissions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 160),
  provider_type text not null check (provider_type in ('mentor','educator','organization','service_provider')),
  website text check (website is null or website ~ '^https://[^[:space:]]+$'),
  biography text not null default '' check (char_length(biography) <= 4000),
  languages text[] not null default '{}',
  subjects text[] not null default '{}',
  learning_stages text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','in_review','approved','needs_changes','rejected')),
  note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.provider_directory_submissions enable row level security;
revoke all on public.provider_directory_submissions from public, anon, authenticated;
grant select, insert, update, delete on public.provider_directory_submissions to service_role;
