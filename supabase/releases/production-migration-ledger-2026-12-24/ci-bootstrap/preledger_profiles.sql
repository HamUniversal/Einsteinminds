-- CI-only schema bootstrap for the production pre-ledger baseline.
-- Reconstructed from the live production catalog on 2026-12-24.
-- This creates schema only: no production profile rows or other learner data.
-- The file is copied into the temporary local Supabase migration directory
-- with a version before the first recorded production migration. It is never
-- applied to the production project and is not part of the 29-entry ledger.

begin;

create table public.profiles (
  id uuid not null,
  display_name text,
  created_at timestamp with time zone not null default now(),
  constraint profiles_pkey primary key (id),
  constraint profiles_id_fkey foreign key (id)
    references auth.users(id) on delete cascade,
  constraint profiles_display_name_length check (
    display_name is null
    or (
      char_length(btrim(display_name)) >= 1
      and char_length(btrim(display_name)) <= 80
    )
  )
);

alter table public.profiles enable row level security;

create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "Users can delete their own profile"
  on public.profiles for delete to authenticated
  using ((select auth.uid()) = id);

create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

commit;
