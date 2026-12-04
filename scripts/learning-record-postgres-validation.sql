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
insert into public.learning_assessment_sessions (
  user_id, thread_id, assessment_id, consent_event_id, subject_area, concept_key,
  concept, question_sha256, assessment_key, context_key, support_seen, status
)
select
  '11111111-1111-4111-8111-111111111111',
  'thread-provenance-test',
  '66666666-6666-4666-8666-666666666666',
  id,
  'mathematics',
  'mathematics:multiplication',
  'Multiplication',
  repeat('b',64),
  repeat('c',64),
  repeat('b',64),
  false,
  'active'
from public.learning_record_consent_events
where user_id = '11111111-1111-4111-8111-111111111111'
  and decision = 'granted'
order by event_sequence desc
limit 1;
do $$
declare claimed_rows integer;
begin
  update public.learning_assessment_sessions
  set request_lock_token = '77777777-7777-4777-8777-777777777777',
      request_lock_expires_at = now() + interval '3 minutes',
      updated_at = now()
  where user_id = '11111111-1111-4111-8111-111111111111'
    and thread_id = 'thread-provenance-test'
    and status = 'active'
    and (request_lock_token is null or request_lock_expires_at < now());
  get diagnostics claimed_rows = row_count;
  if claimed_rows <> 1 then
    raise exception 'The first request should atomically claim an unlocked assessment';
  end if;

  begin
    update public.learning_assessment_sessions
    set request_lock_expires_at = null
    where user_id = '11111111-1111-4111-8111-111111111111'
      and thread_id = 'thread-provenance-test'
      and request_lock_token = '77777777-7777-4777-8777-777777777777';
    raise exception 'A partial assessment request lock unexpectedly succeeded';
  exception when check_violation then
    null;
  end;

  update public.learning_assessment_sessions
  set request_lock_token = '88888888-8888-4888-8888-888888888888',
      request_lock_expires_at = now() + interval '3 minutes',
      updated_at = now()
  where user_id = '11111111-1111-4111-8111-111111111111'
    and thread_id = 'thread-provenance-test'
    and status = 'active'
    and (request_lock_token is null or request_lock_expires_at < now());
  get diagnostics claimed_rows = row_count;
  if claimed_rows <> 0 then
    raise exception 'A concurrent request must not claim an unexpired assessment lock';
  end if;

  update public.learning_assessment_sessions
  set request_lock_expires_at = now() - interval '1 second'
  where user_id = '11111111-1111-4111-8111-111111111111'
    and thread_id = 'thread-provenance-test';

  update public.learning_assessment_sessions
  set request_lock_token = '99999999-9999-4999-8999-999999999999',
      request_lock_expires_at = now() + interval '3 minutes',
      updated_at = now()
  where user_id = '11111111-1111-4111-8111-111111111111'
    and thread_id = 'thread-provenance-test'
    and status = 'active'
    and (request_lock_token is null or request_lock_expires_at < now());
  get diagnostics claimed_rows = row_count;
  if claimed_rows <> 1 then
    raise exception 'An expired assessment lock must be recoverable';
  end if;
end $$;

update public.learning_assessment_sessions
set support_seen = true, request_lock_token = null,
    request_lock_expires_at = null, updated_at = now()
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-test'
  and request_lock_token = '99999999-9999-4999-8999-999999999999';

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
declare
  evidence_rls boolean;
  consent_rls boolean;
  assessment_rls boolean;
  eligibility_rls boolean;
begin
  select relrowsecurity into evidence_rls
  from pg_class where oid = 'public.learning_evidence_events'::regclass;
  select relrowsecurity into consent_rls
  from pg_class where oid = 'public.learning_record_consent_events'::regclass;
  select relrowsecurity into assessment_rls
  from pg_class where oid = 'public.learning_assessment_sessions'::regclass;
  select relrowsecurity into eligibility_rls
  from pg_class where oid = 'public.learning_record_eligibility_events'::regclass;

  if evidence_rls is distinct from true
    or consent_rls is distinct from true
    or assessment_rls is distinct from true
    or eligibility_rls is distinct from true then
    raise exception 'RLS must be enabled on all R42 learning-record tables';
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
  if has_table_privilege('authenticated','public.learning_record_eligibility_events','SELECT')
    or has_table_privilege('authenticated','public.learning_record_eligibility_events','INSERT')
    or has_table_privilege('authenticated','public.learning_record_eligibility_events','UPDATE')
    or has_table_privilege('authenticated','public.learning_record_eligibility_events','DELETE')
    or has_table_privilege('anon','public.learning_record_eligibility_events','SELECT')
    or has_table_privilege('anon','public.learning_record_eligibility_events','INSERT') then
    raise exception 'Client roles must have no eligibility-audit access';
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
  if not has_table_privilege('service_role','public.learning_record_eligibility_events','SELECT')
    or not has_table_privilege('service_role','public.learning_record_eligibility_events','INSERT')
    or has_table_privilege('service_role','public.learning_record_eligibility_events','UPDATE')
    or has_table_privilege('service_role','public.learning_record_eligibility_events','DELETE')
    or has_table_privilege('service_role','public.learning_record_eligibility_events','TRUNCATE') then
    raise exception 'Service role eligibility-audit privileges are not append-only';
  end if;
  if has_table_privilege('authenticated','public.learning_assessment_sessions','SELECT')
    or has_table_privilege('authenticated','public.learning_assessment_sessions','INSERT')
    or has_table_privilege('authenticated','public.learning_assessment_sessions','UPDATE')
    or has_table_privilege('authenticated','public.learning_assessment_sessions','DELETE')
    or has_table_privilege('anon','public.learning_assessment_sessions','SELECT')
    or has_table_privilege('anon','public.learning_assessment_sessions','INSERT') then
    raise exception 'Client roles must have no assessment-session access';
  end if;
  if not has_table_privilege('service_role','public.learning_assessment_sessions','SELECT')
    or not has_table_privilege('service_role','public.learning_assessment_sessions','INSERT')
    or not has_table_privilege('service_role','public.learning_assessment_sessions','UPDATE')
    or has_table_privilege('service_role','public.learning_assessment_sessions','DELETE')
    or has_table_privilege('service_role','public.learning_assessment_sessions','TRUNCATE') then
    raise exception 'Assessment sessions must be server-managed without client access or deletion';
  end if;
  if not exists (
    select 1 from public.learning_assessment_sessions
    where user_id = '11111111-1111-4111-8111-111111111111'
      and thread_id = 'thread-provenance-test'
      and support_seen = true
      and status = 'active'
  ) then
    raise exception 'Server must be able to record an intervening tutor-support event';
  end if;

  if has_function_privilege('anon','public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.complete_learning_assessment(uuid,text,uuid,uuid,text,text)','EXECUTE') then
    raise exception 'Atomic assessment completion RPC must be service-role only';
  end if;
  if has_function_privilege('anon','public.issue_learning_assessment(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.issue_learning_assessment(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid)','EXECUTE')
    or not has_function_privilege('service_role','public.issue_learning_assessment(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid)','EXECUTE') then
    raise exception 'Atomic assessment issuance RPC must be service-role only';
  end if;

  if not has_sequence_privilege('service_role','public.learning_record_consent_events_event_sequence_seq','USAGE')
    or has_sequence_privilege('authenticated','public.learning_record_consent_events_event_sequence_seq','USAGE')
    or has_sequence_privilege('anon','public.learning_record_consent_events_event_sequence_seq','USAGE') then
    raise exception 'Consent sequence access must be service-role only';
  end if;
  if not has_sequence_privilege('service_role','public.learning_record_eligibility_events_event_sequence_seq','USAGE')
    or has_sequence_privilege('authenticated','public.learning_record_eligibility_events_event_sequence_seq','USAGE')
    or has_sequence_privilege('anon','public.learning_record_eligibility_events_event_sequence_seq','USAGE') then
    raise exception 'Eligibility sequence access must be service-role only';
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
      outcome,independence,support_level,assessment_key,attempt_key,source
    ) values (
      '11111111-1111-4111-8111-111111111111','browser-write','mathematics',
      'mathematics:fraud','Fraud','check_assessed','correct','independent','none',
      'browser-assessment','browser-attempt','tutor_check'
    );
    raise exception 'Browser evidence insert unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- Atomic completion tests run as the server role after the browser RLS checks.
set role service_role;

-- A pending assessment tied to the grant before withdrawal must not complete.
update public.learning_assessment_sessions
set request_lock_token = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    request_lock_expires_at = now() + interval '3 minutes'
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-test'
  and status = 'active';

do $$
declare event_count integer; issue_allowed boolean;
begin
  select count(*) into event_count
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-test',
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'correct',
    repeat('c',64)
  );
  if event_count <> 0 then
    raise exception 'A withdrawn consent grant must not complete an assessment';
  end if;
  if exists (
    select 1 from public.learning_evidence_events
    where user_id = '11111111-1111-4111-8111-111111111111'
      and attempt_key = repeat('c',64)
  ) then
    raise exception 'A withdrawn consent grant must not append evidence';
  end if;

  select issued into issue_allowed
  from public.issue_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-withdrawn-issue',
    '15151515-1515-4151-8151-151515151515',
    (select consent_event_id from public.learning_assessment_sessions
      where thread_id = 'thread-provenance-test'),
    'mathematics','mathematics:multiplication','Multiplication',null,
    repeat('1',64),repeat('2',64),repeat('1',64),false,null
  );
  if issue_allowed is distinct from false then
    raise exception 'A withdrawn consent grant must not issue a new assessment';
  end if;
end $$;

-- Re-grant consent after the earlier withdrawal-order test, then bind test
-- sessions to this newest event just as the Edge Function would.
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
  '77777777-7777-4777-8777-777777777779',1
);

update public.learning_assessment_sessions
set consent_event_id = (
  select id from public.learning_record_consent_events
  where user_id = '11111111-1111-4111-8111-111111111111'
    and decision = 'granted'
  order by event_sequence desc limit 1
)
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-test';

-- A timestamp-shaped but future-dated eligibility attestation is not trusted.
reset role;
update auth.users
set raw_app_meta_data = raw_app_meta_data || jsonb_build_object(
  'learning_record_eligibility_verified_at','2099-01-01T00:00:00.000Z'
)
where id = '11111111-1111-4111-8111-111111111111';
set role service_role;

update public.learning_assessment_sessions
set request_lock_token = '17171717-1717-4171-8171-171717171717',
    request_lock_expires_at = now() + interval '3 minutes'
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-test'
  and status = 'active';

do $$
declare v_consent_id uuid; v_issued boolean; event_count integer;
begin
  select id into v_consent_id
  from public.learning_record_consent_events
  where user_id = '11111111-1111-4111-8111-111111111111'
  order by event_sequence desc limit 1;

  select issued into v_issued
  from public.issue_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-future-eligibility-issue',
    '18181818-1818-4181-8181-181818181818',
    v_consent_id,
    'mathematics','mathematics:multiplication','Multiplication',null,
    repeat('9',64),repeat('8',64),repeat('9',64),false,null
  );
  if v_issued is distinct from false then
    raise exception 'A future eligibility timestamp must not authorize assessment issuance';
  end if;

  select count(*) into event_count
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-test',
    '66666666-6666-4666-8666-666666666666',
    '17171717-1717-4171-8171-171717171717',
    'correct',
    repeat('9',64)
  );
  if event_count <> 0 then
    raise exception 'A future eligibility timestamp must not authorize assessment completion';
  end if;
end $$;

reset role;
update auth.users
set raw_app_meta_data = raw_app_meta_data || jsonb_build_object(
  'learning_record_eligibility_verified_at','2026-11-30T00:00:00.000Z'
)
where id = '11111111-1111-4111-8111-111111111111';
set role service_role;
update public.learning_assessment_sessions
set request_lock_token = null, request_lock_expires_at = null, updated_at = now()
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-test'
  and request_lock_token = '17171717-1717-4171-8171-171717171717';

-- Atomic issuance is serialized, consent checked, and compare-and-set protected.
do $$
declare
  v_consent_id uuid;
  v_first_id uuid := '12121212-1212-4121-8121-121212121212';
  v_second_id uuid := '13131313-1313-4131-8131-131313131313';
  v_stale_id uuid := '14141414-1414-4141-8141-141414141414';
  v_issued boolean;
  v_returned_id uuid;
begin
  select id into v_consent_id
  from public.learning_record_consent_events
  where user_id = '11111111-1111-4111-8111-111111111111'
    and decision = 'granted'
  order by event_sequence desc limit 1;

  select issued, assessment_id into v_issued, v_returned_id
  from public.issue_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-issue',
    v_first_id,
    v_consent_id,
    'mathematics',
    'mathematics:multiplication',
    'Multiplication',
    'path-multiplication',
    repeat('1',64),
    repeat('2',64),
    repeat('1',64),
    false,
    null
  );
  if v_issued is distinct from true or v_returned_id is distinct from v_first_id then
    raise exception 'The first server assessment should be issued';
  end if;

  -- A second first-turn request cannot overwrite the first pending assessment.
  select issued, assessment_id into v_issued, v_returned_id
  from public.issue_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-issue',
    v_second_id,
    v_consent_id,
    'mathematics',
    'mathematics:multiplication',
    'Multiplication',
    'path-multiplication',
    repeat('3',64),
    repeat('4',64),
    repeat('3',64),
    false,
    null
  );
  if v_issued is distinct from false then
    raise exception 'A concurrent first-turn issuance must not overwrite an active assessment';
  end if;

  -- The request that owns the previous pending assessment may replace it only
  -- after the old request lease is clear and it names the exact superseded ID.
  select issued, assessment_id into v_issued, v_returned_id
  from public.issue_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-issue',
    v_second_id,
    v_consent_id,
    'mathematics',
    'mathematics:multiplication',
    'Multiplication',
    'path-multiplication',
    repeat('3',64),
    repeat('4',64),
    repeat('3',64),
    false,
    v_first_id
  );
  if v_issued is distinct from true or v_returned_id is distinct from v_second_id then
    raise exception 'A valid superseding assessment should replace its prior pending check';
  end if;

  select issued into v_issued
  from public.issue_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-issue',
    v_stale_id,
    v_consent_id,
    'mathematics',
    'mathematics:multiplication',
    'Multiplication',
    'path-multiplication',
    repeat('5',64),
    repeat('6',64),
    repeat('5',64),
    false,
    v_first_id
  );
  if v_issued is distinct from false then
    raise exception 'A stale supersedes ID must not replace the current pending assessment';
  end if;

  if not exists (
    select 1 from public.learning_assessment_sessions
    where user_id = '11111111-1111-4111-8111-111111111111'
      and thread_id = 'thread-provenance-issue'
      and assessment_id = v_second_id
      and status = 'active'
  ) then
    raise exception 'The winning assessment must remain current after rejected concurrent issuance';
  end if;
end $$;

-- Seed a separate no-support assessment for the independent branch.
insert into public.learning_assessment_sessions (
  user_id, thread_id, assessment_id, consent_event_id, subject_area, concept_key,
  concept, path_id, question_sha256, assessment_key, context_key, support_seen, status
)
select
  '11111111-1111-4111-8111-111111111111',
  'thread-provenance-independent',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  id,
  'mathematics',
  'mathematics:multiplication',
  'Multiplication',
  'path-multiplication',
  repeat('a',64),
  repeat('b',64),
  repeat('a',64),
  false,
  'active'
from public.learning_record_consent_events
where user_id = '11111111-1111-4111-8111-111111111111'
  and decision = 'granted'
order by event_sequence desc
limit 1;

-- Claim the supported test assessment. A wrong token must not create evidence.
update public.learning_assessment_sessions
set request_lock_token = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    request_lock_expires_at = now() + interval '3 minutes'
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-test'
  and status = 'active';

do $$
declare event_count integer;
begin
  select count(*) into event_count
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-test',
    '66666666-6666-4666-8666-666666666666',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'correct',
    repeat('d',64)
  );
  if event_count <> 0 then
    raise exception 'A wrong request lock must not complete an assessment';
  end if;
  if exists (
    select 1 from public.learning_evidence_events
    where user_id = '11111111-1111-4111-8111-111111111111'
      and attempt_key = repeat('d',64)
  ) then
    raise exception 'A wrong request lock must not append evidence';
  end if;
end $$;

-- A server-managed consent block must also prevent evidence writes.
reset role;
update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"learning_record_consent_blocked":"true"}'::jsonb
where id = '11111111-1111-4111-8111-111111111111';
set role service_role;

do $$
declare event_count integer;
begin
  select count(*) into event_count
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-test',
    '66666666-6666-4666-8666-666666666666',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'correct',
    repeat('f',64)
  );
  if event_count <> 0 then
    raise exception 'A blocked learning-record account must not complete an assessment';
  end if;
  if exists (
    select 1 from public.learning_evidence_events
    where user_id = '11111111-1111-4111-8111-111111111111'
      and attempt_key = repeat('f',64)
  ) then
    raise exception 'A blocked learning-record account must not append evidence';
  end if;

  if exists (
    select issued from public.issue_learning_assessment(
      '11111111-1111-4111-8111-111111111111',
      'thread-provenance-blocked-issue',
      '16161616-1616-4161-8161-161616161616',
      (select id from public.learning_record_consent_events
        where user_id = '11111111-1111-4111-8111-111111111111'
          and decision = 'granted'
        order by event_sequence desc limit 1),
      'mathematics','mathematics:multiplication','Multiplication',null,
      repeat('7',64),repeat('8',64),repeat('7',64),false,null
    ) where issued
  ) then
    raise exception 'A blocked learning-record account must not issue a new assessment';
  end if;
end $$;

reset role;
update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"learning_record_consent_blocked":"false"}'::jsonb
where id = '11111111-1111-4111-8111-111111111111';
set role service_role;

-- Supported assessments remain supported in the evidence event.
do $$
declare v_event_id uuid; v_completed boolean;
begin
  select event_id, completed into v_event_id, v_completed
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-test',
    '66666666-6666-4666-8666-666666666666',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'correct',
    repeat('e',64)
  );
  if v_event_id is null or v_completed is distinct from true then
    raise exception 'Supported assessment should complete atomically';
  end if;
  if not exists (
    select 1 from public.learning_evidence_events
    where id = v_event_id and independence = 'supported' and independence_basis = 'unknown' and support_level = 'unknown'
  ) then
    raise exception 'Supported outcome must not be recorded as independent';
  end if;
  if not exists (
    select 1 from public.learning_assessment_sessions
    where thread_id = 'thread-provenance-test' and status = 'completed'
      and request_lock_token is null and request_lock_expires_at is null
  ) then
    raise exception 'Completion must clear the lock and close the session';
  end if;
end $$;

-- Claim the independent test session and verify atomic completion.
update public.learning_assessment_sessions
set request_lock_token = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    request_lock_expires_at = now() + interval '3 minutes'
where user_id = '11111111-1111-4111-8111-111111111111'
  and thread_id = 'thread-provenance-independent'
  and status = 'active';

do $$
declare v_event_id uuid; v_completed boolean; duplicate_count integer;
begin
  select event_id, completed into v_event_id, v_completed
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-independent',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'correct',
    repeat('b',64)
  );
  if v_event_id is null or v_completed is distinct from true then
    raise exception 'Independent assessment should complete atomically';
  end if;
  if not exists (
    select 1 from public.learning_evidence_events
    where id = v_event_id and independence = 'independent' and independence_basis = 'server_assessment_lifecycle' and support_level = 'none'
  ) then
    raise exception 'No-support outcome must be recorded with the verified session state';
  end if;

  select count(*) into duplicate_count
  from public.complete_learning_assessment(
    '11111111-1111-4111-8111-111111111111',
    'thread-provenance-independent',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'correct',
    repeat('b',64)
  );
  if duplicate_count <> 0 then
    raise exception 'A completed assessment must not be replayed';
  end if;
  if (select count(*) from public.learning_evidence_events
      where user_id = '11111111-1111-4111-8111-111111111111'
        and attempt_key = repeat('b',64)) <> 1 then
    raise exception 'Assessment replay must not duplicate evidence';
  end if;
end $$;

reset role;

-- Direct client access to the consent ledger is separately verified by
-- explicit has_table_privilege checks above for anon and authenticated roles.

select 'R42 PostgreSQL schema, RLS, append-only, assessment locking and atomic completion checks passed.' as result;


-- Owner-requested deletion is service-role-only, atomic, idempotent, and
-- leaves the separate append-only consent audit intact.
do $delete_acl$
begin
  if has_function_privilege('anon','public.delete_learning_record(uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.delete_learning_record(uuid,uuid)','EXECUTE')
    or not has_function_privilege('service_role','public.delete_learning_record(uuid,uuid)','EXECUTE') then
    raise exception 'Learning-record deletion RPC must be service-role only';
  end if;
end $delete_acl$;

reset role;
update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"learning_record_consent_blocked":"true"}'::jsonb
where id = '11111111-1111-4111-8111-111111111111';
set role service_role;

do $delete_record$
declare
  v_user_id uuid := '11111111-1111-4111-8111-111111111111';
  v_other_id uuid := '22222222-2222-4222-8222-222222222222';
  v_idempotency_key uuid := 'abababab-abab-4bab-8bab-abababababab';
  v_evidence_before bigint;
  v_sessions_before bigint;
  v_consent_before bigint;
  v_deleted_evidence bigint;
  v_deleted_sessions bigint;
  v_audit_retained boolean;
  v_replay_evidence bigint;
  v_replay_sessions bigint;
  v_replay_audit boolean;
begin
  select count(*) into v_evidence_before
  from public.learning_evidence_events where user_id = v_user_id;
  select count(*) into v_sessions_before
  from public.learning_assessment_sessions where user_id = v_user_id;
  select count(*) into v_consent_before
  from public.learning_record_consent_events where user_id = v_user_id;

  if v_evidence_before < 3 or v_sessions_before < 2 or v_consent_before < 3 then
    raise exception 'Deletion fixture must contain multiple evidence events, sessions and consent decisions';
  end if;
  if (select count(*) from public.learning_evidence_events where user_id = v_other_id) <> 1 then
    raise exception 'Cross-account preservation fixture is missing';
  end if;

  select deleted_evidence_events, deleted_assessment_sessions, consent_audit_retained
  into v_deleted_evidence, v_deleted_sessions, v_audit_retained
  from public.delete_learning_record(v_user_id, v_idempotency_key);

  if v_deleted_evidence <> v_evidence_before
    or v_deleted_sessions <> v_sessions_before
    or v_audit_retained is distinct from true then
    raise exception 'Deletion must remove all owner evidence and sessions while retaining consent audit';
  end if;
  if exists (select 1 from public.learning_evidence_events where user_id = v_user_id)
    or exists (select 1 from public.learning_assessment_sessions where user_id = v_user_id) then
    raise exception 'Owner evidence and assessment sessions must be empty after deletion';
  end if;
  if (select count(*) from public.learning_record_consent_events where user_id = v_user_id) <> v_consent_before + 1 then
    raise exception 'A current grant must receive exactly one append-only withdrawal audit event';
  end if;
  if (select decision from public.learning_record_consent_events
      where user_id = v_user_id order by event_sequence desc limit 1) <> 'withdrawn' then
    raise exception 'Deletion must leave the latest consent decision withdrawn';
  end if;
  if (select count(*) from public.learning_evidence_events where user_id = v_other_id) <> 1 then
    raise exception 'Deleting one learner must not delete another learner evidence';
  end if;

  select deleted_evidence_events, deleted_assessment_sessions, consent_audit_retained
  into v_replay_evidence, v_replay_sessions, v_replay_audit
  from public.delete_learning_record(v_user_id, v_idempotency_key);
  if v_replay_evidence <> 0 or v_replay_sessions <> 0 or v_replay_audit is distinct from true then
    raise exception 'Replaying deletion must be idempotent and preserve consent audit';
  end if;
  if (select count(*) from public.learning_record_consent_events where user_id = v_user_id) <> v_consent_before + 1 then
    raise exception 'Replaying deletion must not duplicate the withdrawal audit event';
  end if;
end $delete_record$;

reset role;

select 'R42 PostgreSQL schema, RLS, append-only, assessment locking, atomic completion and owner deletion checks passed.' as result;
