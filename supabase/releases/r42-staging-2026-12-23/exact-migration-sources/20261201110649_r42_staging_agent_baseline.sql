
-- Staging-only baseline required by the current Ask Einstein Agent.
-- Empty objects only; no production data, credentials, or user records are copied.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists public.user_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_key text not null check (plan_key = any (array['free','pro','enterprise']::text[])),
  billing_cycle text not null default 'monthly' check (billing_cycle = any (array['monthly','yearly','custom']::text[])),
  status text not null default 'active' check (status = any (array['active','paused','revoked','expired']::text[])),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  source text not null default 'admin_grant' check (source = any (array['admin_grant','enterprise_contract','system']::text[])),
  created_by uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_entitlements enable row level security;
revoke all on public.user_entitlements from public, anon, authenticated;
grant select on public.user_entitlements to service_role;

create table if not exists public.paypal_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  paypal_subscription_id text not null unique,
  paypal_plan_id text not null,
  plan_key text not null check (plan_key = any (array['monthly','yearly']::text[])),
  status text not null default 'APPROVAL_PENDING',
  payer_email text,
  payment_status text,
  last_payment_at timestamptz,
  next_billing_time timestamptz,
  cancel_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists paypal_subscriptions_one_pending_or_live_per_user
  on public.paypal_subscriptions (user_id)
  where status = any (array['APPROVAL_PENDING','APPROVED','ACTIVE','SUSPENDED','PAYMENT_FAILED']::text[]);
create index if not exists paypal_subscriptions_user_updated_idx
  on public.paypal_subscriptions (user_id, updated_at desc);
alter table public.paypal_subscriptions enable row level security;
drop policy if exists "Users can read their own PayPal subscription" on public.paypal_subscriptions;
create policy "Users can read their own PayPal subscription"
  on public.paypal_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.paypal_subscriptions from public, anon, authenticated;
grant select on public.paypal_subscriptions to authenticated, service_role;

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
security definer
set search_path = pg_catalog, private
as $function$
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
$function$;
revoke all on function public.consume_ask_quota(uuid,date,integer) from public, anon, authenticated;
grant execute on function public.consume_ask_quota(uuid,date,integer) to service_role;
