-- Local PostgreSQL 17 harness: minimal Supabase-compatible roles and Auth objects.
-- This is a CI fixture only; it does not connect to or emulate a Supabase project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

insert into auth.users(id, raw_app_meta_data, raw_user_meta_data) values
  (
    '11111111-1111-4111-8111-111111111111',
    jsonb_build_object(
      'account_type','adult_role_minimum_age',
      'learning_record_eligibility_verified','true',
      'learning_record_eligibility_policy_version','r42-eligibility-v1',
      'learning_record_eligibility_verified_at','2026-11-30T00:00:00.000Z',
      'learning_record_eligibility_reference','33333333-3333-4333-8333-333333333333',
      'learning_record_consent_blocked','false'
    ),
    '{}'::jsonb
  ),
  ('22222222-2222-4222-8222-222222222222','{}'::jsonb,'{}'::jsonb);
