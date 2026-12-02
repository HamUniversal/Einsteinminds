-- R42 staging-only schema support.
-- Apply only to Supabase project ndbqwonnbxhrcgzhnulb.
-- These tables contain staging account data only.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.user_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.user_workspaces enable row level security;

-- Clear project defaults before granting the narrow browser operations.
revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.user_workspaces from public, anon, authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update on table public.user_workspaces to authenticated;

drop policy if exists r42_staging_profiles_select_own on public.profiles;
create policy r42_staging_profiles_select_own
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists r42_staging_profiles_insert_own on public.profiles;
create policy r42_staging_profiles_insert_own
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists r42_staging_profiles_update_own on public.profiles;
create policy r42_staging_profiles_update_own
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists r42_staging_workspaces_select_own on public.user_workspaces;
create policy r42_staging_workspaces_select_own
  on public.user_workspaces for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists r42_staging_workspaces_insert_own on public.user_workspaces;
create policy r42_staging_workspaces_insert_own
  on public.user_workspaces for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists r42_staging_workspaces_update_own on public.user_workspaces;
create policy r42_staging_workspaces_update_own
  on public.user_workspaces for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
