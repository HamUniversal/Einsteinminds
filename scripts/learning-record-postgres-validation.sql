-- Apply the R42 proposal in the local Postgres 17 Supabase-role harness.
-- Run with psql -v ON_ERROR_STOP=1.
\ir ../supabase/r42/learning_evidence_events.sql

-- Seed two evidence rows and a grant followed by a withdrawal as the server role.
set role service_role;
insert into public.learning_evidence_events (
  user_id, thread_id, subject_area, concept_key, concept, event_type,
  outcome, independence, independence_basis, support_level, assessment_key, attempt_key, source
) values
  ('11111111-1111-4111-8111-111111111111','thread-user-1','mathematics','mathematics:addition','Addition',
   'check_assessed','correct','independent','tutor_model_assessment','none','assessment-one','attempt-one','tutor_check'),
  ('22222222-2222-4222-8222-222222222222','thread-user-2','mathematics','mathematics:subtraction','Subtraction',
   'check_assessed','incorrect','unknown','unknown','unknown','assessment-two','attempt-two','tutor_check');

-- The database must reject a purported independent classification without
-- the explicit tutor-model-assessment provenance.
do $basis$
begin
  begin
    insert into public.learning_evidence_events (
      user_id,thread_id,subject_area,concept_key,concept,event_type,
      outcome,independence,independence_basis,support_level,assessment_key,attempt_key,source
    ) values (
      '11111111-1111-4111-8111-111111111111','invalid-basis','mathematics',
      'mathematics:invalid-basis','Invalid basis','check_assessed','correct',
      'independent','unknown','none','invalid-basis-assessment','invalid-basis-attempt','tutor_check'
    );
    raise exception 'Independent evidence without tutor-model provenance unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end $basis$;


insert into public.learning_record_consent_events (
  user_id, actor_user_id, actor_type, decision, purpose,
  consent_policy_version, notice_sha256, eligibility_policy_version,
  eligibility_reference_id, idempotency_key, schema_version
) values (
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111',
  'self','granted','longitudinal_learning_evidence',
  'r42-learning-record-v1',repeat('a',64),'r42-eligibility-v1',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',1
);
insert into public.learning_record_consent_events (
  user_id, actor_user_id, actor_type, decision, purpose,
  consent_policy_version, notice_sha256, eligibility_policy_version,
  eligibility_reference_id, idempotency_key, schema_version
) values (
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111',
  'self','withdrawn','longitudinal_learning_evidence',
  'r42-learning-record-v1',repeat('a',64),'r42-eligibility-v1',
  '33333333-3333-4333-8333-333333333333',
  '55555555-5555-4555-8555-555555555555',1
);
reset role;

-- Verify the latest consent event follows server-assigned event order.
do $$
declare latest_decision text;
begin
  select decision into latest_decision
  from public.learning_record_consent_events
  where user_id = '11111111-1111-4111-8111-111111111111'
  order by event_sequence desc limit 1;
  if latest_decision <> 'withdrawn' then
    raise exception 'Latest consent event should be withdrawn; got %', latest_decision;
  end if;
end $$;

-- Verify minimum grants and append-only privileges.
do $$
declare evidence_rls boolean; consent_rls boolean;
begin
  select relrowsecurity into evidence_rls from pg_class
    where oid = 'public.learning_evidence_events'::regclass;
  select relrowsecurity into consent_rls from pg_class
    where oid = 'public.learning_record_consent_events'::regclass;
  if evidence_rls is distinct from true or consent_rls is distinct from true then
    raise exception 'RLS must be enabled on both R42 tables';
  end if;

  if not has_table_privilege('authenticated','public.learning_evidence_events','SELECT')
    or has_table_privilege('authenticated','public.learning_evidence_events','INSERT')
    or has_table_privilege('authenticated','public.learning_evidence_events','UPDATE')
    or has_table_privilege('authenticated','public.learning_evidence_events','DELETE') then
    raise exception 'Authenticated must have evidence SELECT only';
  end if;
  if has_table_privilege('anon','public.learning_evidence_events','SELECT')
    or has_table_privilege('anon','public.learning_evidence_events','INSERT') then
    raise exception 'Anon must have no evidence access';
  end if;
  if has_table_privilege('authenticated','public.learning_record_consent_events','SELECT')
    or has_table_privilege('authenticated','public.learning_record_consent_events','INSERT')
    or has_table_privilege('anon','public.learning_record_consent_events','SELECT') then
    raise exception 'Client roles must have no consent-ledger access';
  end if;
  if not has_table_privilege('service_role','public.learning_evidence_events','SELECT')
    or not has_table_privilege('service_role','public.learning_evidence_events','INSERT')
    or has_table_privilege('service_role','public.learning_evidence_events','UPDATE')
    or has_table_privilege('service_role','public.learning_evidence_events','DELETE')
    or has_table_privilege('service_role','public.learning_evidence_events','TRUNCATE') then
    raise exception 'Service role evidence privileges are not append-only';
  end if;
  if not has_table_privilege('service_role','public.learning_record_consent_events','SELECT')
    or not has_table_privilege('service_role','public.learning_record_consent_events','INSERT')
    or has_table_privilege('service_role','public.learning_record_consent_events','UPDATE')
    or has_table_privilege('service_role','public.learning_record_consent_events','DELETE')
    or has_table_privilege('service_role','public.learning_record_consent_events','TRUNCATE') then
    raise exception 'Service role consent privileges are not append-only';
  end if;
  if not has_sequence_privilege('service_role','public.learning_record_consent_events_event_sequence_seq','USAGE')
    or has_sequence_privilege('authenticated','public.learning_record_consent_events_event_sequence_seq','USAGE')
    or has_sequence_privilege('anon','public.learning_record_consent_events_event_sequence_seq','USAGE') then
    raise exception 'Consent sequence access must be service-role only';
  end if;
end $$;

-- User 1 can read only user 1 evidence through the RLS policy.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
declare visible_rows integer;
begin
  select count(*) into visible_rows from public.learning_evidence_events;
  if visible_rows <> 1 then
    raise exception 'User 1 should see exactly one evidence row; saw %', visible_rows;
  end if;
end $$;
reset role;

-- User 2 can read only user 2 evidence.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
do $$
declare visible_rows integer;
begin
  select count(*) into visible_rows from public.learning_evidence_events;
  if visible_rows <> 1 then
    raise exception 'User 2 should see exactly one evidence row; saw %', visible_rows;
  end if;
end $$;
reset role;

-- Authenticated direct insert must fail even when it supplies its own user_id.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
begin
  begin
    insert into public.learning_evidence_events (
      user_id,thread_id,subject_area,concept_key,concept,event_type,
      outcome,independence,independence_basis,support_level,assessment_key,attempt_key,source
    ) values (
      '11111111-1111-4111-8111-111111111111','browser-write','mathematics',
      'mathematics:fraud','Fraud','check_assessed','correct','independent','tutor_model_assessment','none',
      'browser-assessment','browser-attempt','tutor_check'
    );
    raise exception 'Browser evidence insert unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- Direct client access to the consent ledger is separately verified by
-- explicit has_table_privilege checks above for anon and authenticated roles.

select 'R42 PostgreSQL schema, RLS, append-only and consent ordering checks passed.' as result;
