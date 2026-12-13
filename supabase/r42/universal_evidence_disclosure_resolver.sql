-- R42.3 source proposal: tenant-specific learner evidence disclosure and
-- loss-aware Universal Learning Evidence preflight.
-- Apply only to an isolated R42 staging branch after code review.
-- No real identity, tenant, disclosure, pack, crosswalk, or policy rows are seeded.

begin;

-- A tenant learner grant must explicitly carry the disclosure capability.
alter table private.tenant_role_grants
  drop constraint if exists tenant_role_grant_capability_allowlist;
alter table private.tenant_role_grants
  add constraint tenant_role_grant_capability_allowlist check (
    case role_key
      when 'learner' then capabilities <@ array[
        'learner.profile.read.self',
        'learning.workspace.read.self',
        'learning.workspace.write.self',
        'learning.evidence.read.self',
        'learning.evidence.export.self',
        'learning.evidence.delete.request.self',
        'learning.consent.manage.self',
        'learning.evidence.disclose.tenant'
      ]::text[]
      when 'educator' then capabilities <@ array[
        'class.roster.read.assigned',
        'class.assignment.manage.assigned',
        'learning.activity.assign.assigned',
        'learning.work.review.assigned',
        'learning.evidence.read.assigned'
      ]::text[]
      when 'tenant_admin' then capabilities <@ array[
        'tenant.membership.read',
        'tenant.membership.manage',
        'tenant.policy.read',
        'tenant.integration.read',
        'tenant.integration.manage',
        'tenant.audit.read.metadata'
      ]::text[]
      when 'integration_admin' then capabilities <@ array[
        'tenant.integration.read',
        'tenant.integration.manage'
      ]::text[]
      when 'records_steward' then capabilities <@ array[
        'learning.record.export.approve',
        'learning.record.disclosure.review',
        'learning.record.correction.process',
        'learning.record.deletion.process'
      ]::text[]
      else false
    end
  );

-- The identity map is purpose-specific. Do not reuse the general platform
-- principal_ref as a portable learner identifier.
create table if not exists private.learning_evidence_identity_refs (
  mapping_ref text primary key default (
    'evidence-map:' || replace(gen_random_uuid()::text, '-', '')
  ),
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  purpose_id text not null
    check (purpose_id = 'universal-learning-evidence'),
  learner_ref text not null unique
    check (learner_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  key_version text not null
    check (key_version ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  status text not null default 'active'
    check (status in ('active','suspended','retired')),
  created_by_ref text not null
    check (created_by_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_identity_refs_map_ref_opaque
    check (mapping_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$')
);
create index if not exists learning_evidence_identity_refs_status_idx
  on private.learning_evidence_identity_refs(status, purpose_id);
create unique index if not exists learning_evidence_identity_refs_one_active_per_user_idx
  on private.learning_evidence_identity_refs(auth_user_id, purpose_id)
  where status = 'active';

-- Separate disclosure purpose ledger. Collection consent in
-- learning_record_consent_events does not grant institutional disclosure.
create table if not exists private.learning_evidence_disclosure_events (
  event_id uuid primary key default gen_random_uuid(),
  event_sequence bigint generated always as identity unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  tenant_ref text not null references private.tenant_registry(tenant_ref),
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  actor_type text not null check (actor_type = 'self'),
  decision text not null check (decision in ('granted','withdrawn')),
  purpose_id text not null
    check (purpose_id = 'institutional-learning-evidence-disclosure'),
  source_policy_ref text not null
    check (source_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  policy_version text not null
    check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  notice_sha256 text not null
    check (notice_sha256 ~ '^[0-9a-f]{64}$'),
  idempotency_key uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_disclosure_actor_is_owner
    check (actor_user_id = user_id),
  constraint learning_evidence_disclosure_id_user_tenant_unique
    unique (event_id, user_id, tenant_ref),
  constraint learning_evidence_disclosure_idempotency_unique
    unique (user_id, tenant_ref, idempotency_key)
);
create index if not exists learning_evidence_disclosure_latest_idx
  on private.learning_evidence_disclosure_events(user_id, tenant_ref, event_sequence desc);

-- Versioned, privately stored domain-pack manifests. A pack cannot be used
-- merely because its JSON is valid; it must also be explicitly published.
create table if not exists private.learning_evidence_domain_packs (
  pack_id text not null
    check (pack_id ~ '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$'),
  pack_version text not null
    check (pack_version ~ '^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$'),
  pack_manifest jsonb not null
    check (jsonb_typeof(pack_manifest) = 'object'),
  manifest_sha256 text not null
    check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft'
    check (status in ('draft','published','withdrawn')),
  review_ref text
    check (review_ref is null or review_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (pack_id, pack_version),
  constraint learning_evidence_pack_manifest_identity
    check (
      pack_manifest->>'packId' = pack_id
      and pack_manifest->>'packVersion' = pack_version
    ),
  constraint learning_evidence_pack_published_review
    check (
      status <> 'published'
      or (
        review_ref is not null
        and approved_at is not null
        and published_at is not null
      )
    )
);
create index if not exists learning_evidence_domain_packs_status_idx
  on private.learning_evidence_domain_packs(status, pack_id, pack_version);

-- Local R42 concept keys map to explicit competencies only after a recorded
-- review. No concept text or framework alignment is inferred at request time.
create table if not exists private.learning_evidence_competency_crosswalks (
  crosswalk_id uuid primary key default gen_random_uuid(),
  source_subject_area text not null check (source_subject_area in (
    'mathematics','physics','chemistry','biology','earth-science','computer-science',
    'robotics-engineering','languages','history-civics','literature','social-sciences',
    'arts-design','economics-business','health-education','law-finance','vocational',
    'reading-literacy','interdisciplinary','unspecified'
  )),
  source_concept_key text not null
    check (char_length(source_concept_key) between 1 and 160),
  pack_id text not null,
  pack_version text not null,
  competency_id text not null
    check (competency_id ~ '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$'),
  framework_id text not null
    check (char_length(framework_id) between 1 and 120),
  framework_version text not null
    check (framework_version ~ '^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$'),
  framework_competency_id text not null
    check (char_length(framework_competency_id) between 1 and 160),
  mapping_confidence text not null
    check (mapping_confidence in ('high','medium','low','unreviewed')),
  status text not null default 'pending_review'
    check (status in ('pending_review','approved','revoked')),
  review_ref text
    check (review_ref is null or review_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  approved_at timestamptz,
  effective_from timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_crosswalk_pack_fkey
    foreign key (pack_id, pack_version)
    references private.learning_evidence_domain_packs(pack_id, pack_version),
  constraint learning_evidence_crosswalk_approval_complete
    check (
      status <> 'approved'
      or (
        mapping_confidence in ('high','medium')
        and review_ref is not null
        and approved_at is not null
        and effective_from is not null
      )
    ),
  constraint learning_evidence_crosswalk_identity_unique
    unique (
      source_subject_area, source_concept_key, pack_id, pack_version,
      competency_id, framework_id, framework_version, framework_competency_id
    )
);
create index if not exists learning_evidence_crosswalk_lookup_idx
  on private.learning_evidence_competency_crosswalks(
    source_subject_area, source_concept_key, status, effective_from
  );

-- Links the approved institution-disclosure notice/policy to its canonical
-- contract version. The table starts empty; a notice must be reviewed before
-- an Edge Function can create a disclosure grant.
create table if not exists private.learning_evidence_purpose_policy_mappings (
  source_policy_ref text primary key
    check (source_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  purpose_id text not null
    check (purpose_id = 'institutional-learning-evidence-disclosure'),
  policy_version text not null
    check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  notice_sha256 text not null
    check (notice_sha256 ~ '^[0-9a-f]{64}
    check (status in ('pending_review','approved','withdrawn')),
  review_ref text
    check (review_ref is null or review_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  approved_at timestamptz,
  effective_from timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_purpose_policy_approval_complete
    check (
      status <> 'approved'
      or (
        review_ref is not null
        and approved_at is not null
        and effective_from is not null
      )
    )
);

-- Immutable event-time Tutor provenance. Legacy R42 events that predate this
-- table intentionally have no row and cannot pass the Universal bridge.
alter table public.learning_evidence_events
  add constraint learning_evidence_events_id_user_unique unique (id, user_id);

create table if not exists private.learning_evidence_tutor_policy_provenance (
  event_id uuid primary key,
  user_id uuid not null,
  policy_version text not null
    check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  policy_ref text not null
    check (policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  execution_ref text not null
    check (execution_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  captured_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_tutor_policy_event_user_fkey
    foreign key (event_id, user_id)
    references public.learning_evidence_events(id, user_id)
    on delete cascade
);

-- Capture the policy snapshot that issued the assessment question. The
-- completion RPC inserts the evidence event while the same assessment session
-- is still active, so this trigger attaches source provenance atomically.
alter table public.learning_assessment_sessions
  add column if not exists tutor_policy_version text,
  add column if not exists tutor_policy_ref text,
  add column if not exists tutor_execution_ref text;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.learning_assessment_sessions'::regclass
      and conname = 'learning_assessment_sessions_tutor_policy_pair'
  ) then
    alter table public.learning_assessment_sessions
      add constraint learning_assessment_sessions_tutor_policy_pair check (
        (
          tutor_policy_version is null
          and tutor_policy_ref is null
          and tutor_execution_ref is null
        )
        or (
          tutor_policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
          and tutor_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
          and tutor_execution_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
        )
      );
  end if;
end
$migration$;

create or replace function private.clear_tutor_policy_on_assessment_reissue()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.assessment_id is distinct from old.assessment_id
    or new.consent_event_id is distinct from old.consent_event_id
    or new.issued_at is distinct from old.issued_at then
    new.tutor_policy_version := null;
    new.tutor_policy_ref := null;
    new.tutor_execution_ref := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists learning_assessment_clear_tutor_policy
  on public.learning_assessment_sessions;
create trigger learning_assessment_clear_tutor_policy
before update on public.learning_assessment_sessions
for each row
execute function private.clear_tutor_policy_on_assessment_reissue();

create or replace function public.issue_learning_assessment_v2(
  p_user_id uuid,
  p_thread_id text,
  p_assessment_id uuid,
  p_consent_event_id uuid,
  p_subject_area text,
  p_concept_key text,
  p_concept text,
  p_path_id text,
  p_question_sha256 text,
  p_assessment_key text,
  p_context_key text,
  p_support_seen boolean,
  p_supersedes_assessment_id uuid,
  p_tutor_policy_version text,
  p_tutor_policy_ref text,
  p_tutor_execution_ref text
)
returns table(issued boolean, assessment_id uuid)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_issued boolean;
  v_assessment_id uuid;
begin
  if p_tutor_policy_version is null
    or p_tutor_policy_version !~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    or p_tutor_policy_ref is null
    or p_tutor_policy_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    or p_tutor_execution_ref is null
    or p_tutor_execution_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    raise exception using errcode = '22023',
      message = 'Invalid Tutor policy provenance';
  end if;

  select issued, assessment_id
    into v_issued, v_assessment_id
  from public.issue_learning_assessment(
    p_user_id,
    p_thread_id,
    p_assessment_id,
    p_consent_event_id,
    p_subject_area,
    p_concept_key,
    p_concept,
    p_path_id,
    p_question_sha256,
    p_assessment_key,
    p_context_key,
    p_support_seen,
    p_supersedes_assessment_id
  );

  if coalesce(v_issued, false) is false then
    return query select false, null::uuid;
    return;
  end if;

  update public.learning_assessment_sessions
  set tutor_policy_version = p_tutor_policy_version,
      tutor_policy_ref = p_tutor_policy_ref,
      tutor_execution_ref = p_tutor_execution_ref
  where user_id = p_user_id
    and thread_id = p_thread_id
    and assessment_id = p_assessment_id
    and status = 'active';

  if not found then
    raise exception using errcode = '40001',
      message = 'Assessment policy provenance could not be attached';
  end if;

  return query select true, p_assessment_id;
end;
$function$;

revoke all on function public.issue_learning_assessment_v2(
  uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid,text,text,text
) from public, anon, authenticated;
grant execute on function public.issue_learning_assessment_v2(
  uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid,text,text,text
) to service_role;

create or replace function private.capture_tutor_policy_provenance()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_session public.learning_assessment_sessions%rowtype;
begin
  select * into v_session
  from public.learning_assessment_sessions
  where user_id = new.user_id
    and thread_id = new.thread_id
    and consent_event_id = new.consent_event_id
    and status = 'active';

  if found
    and v_session.tutor_policy_version is not null
    and v_session.tutor_policy_ref is not null
    and v_session.tutor_execution_ref is not null then
    insert into private.learning_evidence_tutor_policy_provenance(
      event_id, user_id, policy_version, policy_ref, execution_ref
    ) values (
      new.id, new.user_id,
      v_session.tutor_policy_version,
      v_session.tutor_policy_ref,
      v_session.tutor_execution_ref
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists learning_evidence_capture_tutor_policy
  on public.learning_evidence_events;
create trigger learning_evidence_capture_tutor_policy
after insert on public.learning_evidence_events
for each row
execute function private.capture_tutor_policy_provenance();

-- All registries are private, RLS-enabled, and service-role-only.
alter table private.learning_evidence_identity_refs enable row level security;
alter table private.learning_evidence_disclosure_events enable row level security;
alter table private.learning_evidence_domain_packs enable row level security;
alter table private.learning_evidence_competency_crosswalks enable row level security;
alter table private.learning_evidence_purpose_policy_mappings enable row level security;
alter table private.learning_evidence_tutor_policy_provenance enable row level security;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

revoke all on private.learning_evidence_identity_refs
  from public, anon, authenticated;
revoke all on private.learning_evidence_disclosure_events
  from public, anon, authenticated;
revoke all on private.learning_evidence_domain_packs
  from public, anon, authenticated;
revoke all on private.learning_evidence_competency_crosswalks
  from public, anon, authenticated;
revoke all on private.learning_evidence_purpose_policy_mappings
  from public, anon, authenticated;
revoke all on private.learning_evidence_tutor_policy_provenance
  from public, anon, authenticated;

grant select, insert, update on private.learning_evidence_identity_refs to service_role;
grant select, insert on private.learning_evidence_disclosure_events to service_role;
grant select, insert, update on private.learning_evidence_domain_packs to service_role;
grant select, insert, update on private.learning_evidence_competency_crosswalks to service_role;
grant select, insert, update on private.learning_evidence_purpose_policy_mappings to service_role;
grant select, insert on private.learning_evidence_tutor_policy_provenance to service_role;

revoke update, delete, truncate, references, trigger
  on private.learning_evidence_disclosure_events from service_role;
revoke update, delete, truncate, references, trigger
  on private.learning_evidence_tutor_policy_provenance from service_role;

grant usage, select on sequence private.learning_evidence_disclosure_events_event_sequence_seq
  to service_role;

-- Create a disclosure decision only after re-checking current collection
-- consent, eligibility, tenant membership/capability, and the exact approved
-- disclosure notice. Withdrawal is always available to the same user after
-- a prior self-grant, even when membership or eligibility later changes.
create or replace function public.append_learning_evidence_disclosure_decision_v1(
  p_user_id uuid,
  p_tenant_ref text,
  p_decision text,
  p_policy_ref text,
  p_policy_version text,
  p_notice_sha256 text,
  p_idempotency_key uuid,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_existing private.learning_evidence_disclosure_events%rowtype;
  v_latest private.learning_evidence_disclosure_events%rowtype;
  v_policy private.learning_evidence_purpose_policy_mappings%rowtype;
  v_identity private.learning_evidence_identity_refs%rowtype;
  v_tenant private.tenant_registry%rowtype;
  v_collection public.learning_record_consent_events%rowtype;
  v_authority jsonb;
  v_new_id uuid;
  v_has_latest boolean := false;
begin
  if p_user_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    or p_decision is null
    or p_decision not in ('granted','withdrawn')
    or p_idempotency_key is null
    or p_correlation_ref is null
    or p_correlation_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    return jsonb_build_object('ok', false, 'reason_code', 'invalid_request');
  end if;

  -- Serialize grant, withdrawal and replay for this exact subject/tenant pair.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || '|' || p_tenant_ref, 0)
  );

  select * into v_existing
  from private.learning_evidence_disclosure_events
  where user_id = p_user_id
    and tenant_ref = p_tenant_ref
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.decision is distinct from p_decision
      or (p_decision = 'granted' and (
        v_existing.source_policy_ref is distinct from p_policy_ref
        or v_existing.policy_version is distinct from p_policy_version
        or v_existing.notice_sha256 is distinct from p_notice_sha256
      )) then
      return jsonb_build_object('ok', false, 'reason_code', 'idempotency_key_reused');
    end if;
    return jsonb_build_object(
      'ok', true,
      'decision_ref', v_existing.event_id,
      'decision', v_existing.decision,
      'replayed', true
    );
  end if;

  select * into v_latest
  from private.learning_evidence_disclosure_events
  where user_id = p_user_id
    and tenant_ref = p_tenant_ref
  order by event_sequence desc
  limit 1;
  v_has_latest := found;

  if p_decision = 'withdrawn' then
    if not found or v_latest.decision <> 'granted' then
      return jsonb_build_object('ok', false, 'reason_code', 'no_active_disclosure_grant');
    end if;

    insert into private.learning_evidence_disclosure_events(
      user_id, tenant_ref, actor_user_id, actor_type, decision, purpose_id,
      source_policy_ref, policy_version, notice_sha256, idempotency_key
    ) values (
      p_user_id, p_tenant_ref, p_user_id, 'self', 'withdrawn',
      'institutional-learning-evidence-disclosure',
      v_latest.source_policy_ref, v_latest.policy_version,
      v_latest.notice_sha256, p_idempotency_key
    )
    returning event_id into v_new_id;

    return jsonb_build_object(
      'ok', true, 'decision_ref', v_new_id, 'decision', 'withdrawn', 'replayed', false
    );
  end if;

  select * into v_policy
  from private.learning_evidence_purpose_policy_mappings
  where source_policy_ref = p_policy_ref
    and purpose_id = 'institutional-learning-evidence-disclosure'
    and policy_version = p_policy_version
    and notice_sha256 = p_notice_sha256
    and status = 'approved'
    and approved_at <= clock_timestamp()
    and effective_from <= clock_timestamp();

  if not found then
    return jsonb_build_object('ok', false, 'reason_code', 'disclosure_policy_not_approved');
  end if;

  select * into v_tenant
  from private.tenant_registry
  where tenant_ref = p_tenant_ref
    and status = 'active'
    and verification_status = 'verified';

  if not found then
    return jsonb_build_object('ok', false, 'reason_code', 'tenant_not_active');
  end if;

  select * into v_identity
  from private.learning_evidence_identity_refs
  where auth_user_id = p_user_id
    and purpose_id = 'universal-learning-evidence'
    and status = 'active';

  if not found then
    return jsonb_build_object('ok', false, 'reason_code', 'learner_identity_mapping_missing');
  end if;

  -- The caller verifies current eligibility through Supabase Auth before this
  -- service-role-only RPC; the database independently rechecks the ledger.

  select * into v_collection
  from public.learning_record_consent_events
  where user_id = p_user_id
  order by event_sequence desc
  limit 1;

  if not found
    or v_collection.actor_user_id <> p_user_id
    or v_collection.actor_type <> 'self'
    or v_collection.decision <> 'granted'
    or v_collection.purpose <> 'longitudinal_learning_evidence'
    or v_collection.consent_policy_version <> 'r42-learning-record-v1'
    or v_collection.eligibility_policy_version <> 'r42-eligibility-v1'
    or v_collection.eligibility_reference_id is null
    or v_collection.schema_version <> 1
    or v_collection.notice_sha256 !~ '^[0-9a-fA-F]{64}
    return jsonb_build_object('ok', false, 'reason_code', 'collection_consent_not_current');
  end if;

  v_authority := public.authorize_tenant_capability_v1(
    p_user_id,
    p_tenant_ref,
    'learning.evidence.disclose.tenant',
    'learner',
    v_identity.learner_ref,
    p_correlation_ref
  );

  if coalesce((v_authority->>'allowed')::boolean, false) is false then
    return jsonb_build_object(
      'ok', false,
      'reason_code', 'tenant_disclosure_capability_denied',
      'authority_reason_code', v_authority->>'reason_code'
    );
  end if;

  if v_has_latest
    and v_latest.decision = 'granted'
    and v_latest.source_policy_ref = p_policy_ref
    and v_latest.policy_version = p_policy_version
    and v_latest.notice_sha256 = p_notice_sha256 then
    return jsonb_build_object(
      'ok', true,
      'decision_ref', v_latest.event_id,
      'decision', 'granted',
      'already_granted', true
    );
  end if;

  insert into private.learning_evidence_disclosure_events(
    user_id, tenant_ref, actor_user_id, actor_type, decision, purpose_id,
    source_policy_ref, policy_version, notice_sha256, idempotency_key
  ) values (
    p_user_id, p_tenant_ref, p_user_id, 'self', 'granted',
    'institutional-learning-evidence-disclosure',
    p_policy_ref, p_policy_version, p_notice_sha256, p_idempotency_key
  )
  returning event_id into v_new_id;

  return jsonb_build_object(
    'ok', true, 'decision_ref', v_new_id, 'decision', 'granted', 'replayed', false
  );
end;
$function$;

create or replace function public.get_learning_evidence_disclosure_status_v1(
  p_user_id uuid,
  p_tenant_ref text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'ok', true,
        'decision_ref', d.event_id,
        'decision', d.decision,
        'purpose_id', d.purpose_id,
        'created_at', d.created_at
      )
      from private.learning_evidence_disclosure_events d
      where d.user_id = p_user_id
        and d.tenant_ref = p_tenant_ref
      order by d.event_sequence desc
      limit 1
    ),
    jsonb_build_object('ok', true, 'decision', 'none')
  );
$function$;

create or replace function public.get_learning_evidence_disclosure_notice_v1(
  p_tenant_ref text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'ok', true,
        'sourcePolicyRef', m.source_policy_ref,
        'purposeId', m.purpose_id,
        'policyVersion', m.policy_version,
        'noticeSha256', m.notice_sha256,
        'noticeText', m.notice_text,
        'reviewRef', m.review_ref,
        'approvedAt', m.approved_at,
        'effectiveFrom', m.effective_from
      )
      from private.learning_evidence_purpose_policy_mappings m
      join private.tenant_registry t
        on t.tenant_ref = p_tenant_ref
       and t.status = 'active'
       and t.verification_status = 'verified'
      where m.purpose_id = 'institutional-learning-evidence-disclosure'
        and m.status = 'approved'
        and m.approved_at <= clock_timestamp()
        and m.effective_from <= clock_timestamp()
      order by m.effective_from desc, m.approved_at desc, m.source_policy_ref
      limit 1
    ),
    jsonb_build_object('ok', false, 'reason_code', 'no_approved_disclosure_notice')
  );
$function$;

-- This resolver returns only server-side source material. It does not create
-- projections or learner records. Ambiguous mappings intentionally return null.
create or replace function public.resolve_r42_universal_evidence_inputs_v1(
  p_user_id uuid,
  p_event_id uuid,
  p_tenant_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_event public.learning_evidence_events%rowtype;
  v_consent jsonb;
  v_identity jsonb;
  v_disclosure jsonb;
  v_pack jsonb;
  v_pack_hash text;
  v_crosswalk jsonb;
  v_policy jsonb;
  v_tutor jsonb;
  v_crosswalk_count integer;
begin
  if p_user_id is null or p_event_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    return jsonb_build_object('ok', false, 'found', false, 'reason_code', 'invalid_request');
  end if;

  select * into v_event
  from public.learning_evidence_events
  where id = p_event_id
    and user_id = p_user_id;

  if not found then
    return jsonb_build_object('ok', true, 'found', false);
  end if;

  select jsonb_build_object(
    'id', c.id,
    'user_id', c.user_id,
    'actor_type', c.actor_type,
    'decision', c.decision,
    'purpose', c.purpose,
    'consent_policy_version', c.consent_policy_version,
    'created_at', c.created_at,
    'isLatest', c.event_sequence = (
      select max(latest.event_sequence)
      from public.learning_record_consent_events latest
      where latest.user_id = c.user_id
    )
  )
  into v_consent
  from public.learning_record_consent_events c
  where c.id = v_event.consent_event_id
    and c.user_id = p_user_id;

  select jsonb_build_object(
    'userId', i.auth_user_id,
    'status', i.status,
    'purpose', i.purpose_id,
    'learnerRef', i.learner_ref,
    'mappingRef', i.mapping_ref,
    'keyVersion', i.key_version
  )
  into v_identity
  from private.learning_evidence_identity_refs i
  where i.auth_user_id = p_user_id
    and i.purpose_id = 'universal-learning-evidence';

  select jsonb_build_object(
    'id', d.event_id,
    'user_id', d.user_id,
    'tenant_ref', d.tenant_ref,
    'actor_user_id', d.actor_user_id,
    'actor_type', d.actor_type,
    'decision', d.decision,
    'purpose', d.purpose_id,
    'policy_ref', d.source_policy_ref,
    'policy_version', d.policy_version,
    'notice_sha256', d.notice_sha256,
    'created_at', d.created_at,
    'isLatest', d.event_sequence = (
      select max(latest.event_sequence)
      from private.learning_evidence_disclosure_events latest
      where latest.user_id = d.user_id
        and latest.tenant_ref = d.tenant_ref
    )
  )
  into v_disclosure
  from private.learning_evidence_disclosure_events d
  where d.user_id = p_user_id
    and d.tenant_ref = p_tenant_ref
  order by d.event_sequence desc
  limit 1;

  -- A later grant is not retroactive, and a later withdrawal blocks sharing.
  if coalesce(v_disclosure->>'decision', '') <> 'granted'
    or coalesce((v_disclosure->>'isLatest')::boolean, false) is false
    or (v_disclosure->>'created_at')::timestamptz > v_event.occurred_at
    or v_disclosure->>'purpose' <> 'institutional-learning-evidence-disclosure' then
    v_disclosure := null;
  end if;

  -- A current tenant learner-scope grant is independently required. This
  -- writes the current allow/deny decision to the append-only authority journal.
  if v_identity is not null and v_disclosure is not null then
    v_authority := public.authorize_tenant_capability_v1(
      p_user_id,
      p_tenant_ref,
      'learning.evidence.disclose.tenant',
      'learner',
      v_identity->>'learnerRef',
      p_event_id::text
    );
  else
    v_authority := jsonb_build_object('allowed', false, 'reason_code', 'disclosure_or_identity_missing');
  end if;

  -- The explicit disclosure event is the purpose decision; the current,
  -- exact-scope learner grant is the authority reference.
  if coalesce((v_authority->>'allowed')::boolean, false) is true
    and v_disclosure is not null then
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', v_identity->>'learnerRef',
      'decision', 'allowed',
      'current', true,
      'tenantRef', p_tenant_ref,
      'decisionRef', v_disclosure->>'id',
      'authorityRef', 'tenant-grant:' || (v_authority->>'grant_id')
    );
  else
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', coalesce(v_identity->>'learnerRef', ''),
      'decision', 'denied',
      'current', false,
      'tenantRef', p_tenant_ref,
      'decisionRef', coalesce(v_disclosure->>'id', 'disclosure-missing'),
      'authorityRef', coalesce('tenant-grant:' || (v_authority->>'grant_id'), 'authority-denied')
    );
  end if;

  select count(*) into v_crosswalk_count
  from private.learning_evidence_competency_crosswalks x
  join private.learning_evidence_domain_packs p
    on p.pack_id = x.pack_id
   and p.pack_version = x.pack_version
  where x.source_subject_area = v_event.subject_area
    and x.source_concept_key = v_event.concept_key
    and x.status = 'approved'
    and x.mapping_confidence in ('high','medium')
    and x.approved_at <= v_event.occurred_at
    and x.effective_from <= v_event.occurred_at
    and p.status = 'published'
    and p.published_at <= v_event.occurred_at
    and p.pack_manifest->>'lifecycle' in ('pilot','production')
    and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
    and exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
      where competency->>'competencyId' = x.competency_id
        and jsonb_typeof(competency->'frameworkMappings') = 'array'
        and exists (
          select 1
          from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
          where framework_mapping->>'frameworkId' = x.framework_id
            and framework_mapping->>'frameworkVersion' = x.framework_version
            and framework_mapping->>'competencyId' = x.framework_competency_id
            and framework_mapping->>'mappingConfidence' in ('high','medium')
        )
    );

  if v_crosswalk_count = 1 then
    select p.pack_manifest, p.manifest_sha256,
      jsonb_build_object(
        'status', x.status,
        'sourceSubjectArea', x.source_subject_area,
        'sourceConceptKey', x.source_concept_key,
        'packId', x.pack_id,
        'packVersion', x.pack_version,
        'competencyId', x.competency_id,
        'frameworkId', x.framework_id,
        'frameworkVersion', x.framework_version,
        'frameworkCompetencyId', x.framework_competency_id,
        'mappingConfidence', x.mapping_confidence,
        'reviewRef', x.review_ref,
        'approvedAt', x.approved_at,
        'effectiveFrom', x.effective_from
      )
    into v_pack, v_pack_hash, v_crosswalk
    from private.learning_evidence_competency_crosswalks x
    join private.learning_evidence_domain_packs p
      on p.pack_id = x.pack_id
     and p.pack_version = x.pack_version
    where x.source_subject_area = v_event.subject_area
      and x.source_concept_key = v_event.concept_key
      and x.status = 'approved'
      and x.mapping_confidence in ('high','medium')
      and x.approved_at <= v_event.occurred_at
      and x.effective_from <= v_event.occurred_at
      and p.status = 'published'
      and p.published_at <= v_event.occurred_at
      and p.pack_manifest->>'lifecycle' in ('pilot','production')
      and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
      and exists (
        select 1
        from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
        where competency->>'competencyId' = x.competency_id
          and jsonb_typeof(competency->'frameworkMappings') = 'array'
          and exists (
            select 1
            from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
            where framework_mapping->>'frameworkId' = x.framework_id
              and framework_mapping->>'frameworkVersion' = x.framework_version
              and framework_mapping->>'competencyId' = x.framework_competency_id
              and framework_mapping->>'mappingConfidence' in ('high','medium')
          )
      );
  end if;

  select jsonb_build_object(
    'status', m.status,
    'sourcePolicyRef', m.source_policy_ref,
    'purposeId', m.purpose_id,
    'policyVersion', m.policy_version,
    'reviewRef', m.review_ref,
    'approvedAt', m.approved_at,
    'effectiveFrom', m.effective_from
  )
  into v_policy
  from private.learning_evidence_purpose_policy_mappings m
  where m.source_policy_ref = v_disclosure->>'policy_ref'
    and m.purpose_id = 'institutional-learning-evidence-disclosure'
    and m.status = 'approved'
    and m.approved_at <= (v_disclosure->>'created_at')::timestamptz
    and m.effective_from <= (v_disclosure->>'created_at')::timestamptz;

  select jsonb_build_object(
    'verified', true,
    'source', 'tutor',
    'policyVersion', t.policy_version,
    'policyRef', t.policy_ref,
    'executionRef', t.execution_ref
  )
  into v_tutor
  from private.learning_evidence_tutor_policy_provenance t
  where t.event_id = v_event.id
    and t.user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sourceEvent', to_jsonb(v_event),
    'consentDecision', v_consent,
    'identityMapping', v_identity,
    'tenantDisclosure', v_disclosure,
    'tenantAuthority', v_authority,
    'domainPack', v_pack,
    'domainPackSha256', v_pack_hash,
    'competencyMapping', v_crosswalk,
    'crosswalkAmbiguous', v_crosswalk_count > 1,
    'purposePolicyMapping', v_policy,
    'tutorProvenance', v_tutor
  );
end;
$function$;

-- All RPCs are internal service boundaries. The browser cannot execute them.
revoke all on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) from public, anon, authenticated;
revoke all on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  from public, anon, authenticated;
revoke all on function public.get_learning_evidence_disclosure_notice_v1(text)
  from public, anon, authenticated;
revoke all on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  from public, anon, authenticated;

grant execute on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) to service_role;
grant execute on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  to service_role;
grant execute on function public.get_learning_evidence_disclosure_notice_v1(text)
  to service_role;
grant execute on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  to service_role;

commit;

    or v_collection.created_at > clock_timestamp() then
    return jsonb_build_object('ok', false, 'reason_code', 'collection_consent_not_current');
  end if;

  v_authority := public.authorize_tenant_capability_v1(
    p_user_id,
    p_tenant_ref,
    'learning.evidence.disclose.tenant',
    'learner',
    v_identity.learner_ref,
    p_correlation_ref
  );

  if coalesce((v_authority->>'allowed')::boolean, false) is false then
    return jsonb_build_object(
      'ok', false,
      'reason_code', 'tenant_disclosure_capability_denied',
      'authority_reason_code', v_authority->>'reason_code'
    );
  end if;

  if v_has_latest and v_latest.decision = 'granted' then
    return jsonb_build_object(
      'ok', true,
      'decision_ref', v_latest.event_id,
      'decision', 'granted',
      'already_granted', true
    );
  end if;

  insert into private.learning_evidence_disclosure_events(
    user_id, tenant_ref, actor_user_id, actor_type, decision, purpose_id,
    source_policy_ref, policy_version, notice_sha256, idempotency_key
  ) values (
    p_user_id, p_tenant_ref, p_user_id, 'self', 'granted',
    'institutional-learning-evidence-disclosure',
    p_policy_ref, p_policy_version, p_notice_sha256, p_idempotency_key
  )
  returning event_id into v_new_id;

  return jsonb_build_object(
    'ok', true, 'decision_ref', v_new_id, 'decision', 'granted', 'replayed', false
  );
end;
$function$;

create or replace function public.get_learning_evidence_disclosure_status_v1(
  p_user_id uuid,
  p_tenant_ref text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'ok', true,
        'decision_ref', d.event_id,
        'decision', d.decision,
        'purpose_id', d.purpose_id,
        'created_at', d.created_at
      )
      from private.learning_evidence_disclosure_events d
      where d.user_id = p_user_id
        and d.tenant_ref = p_tenant_ref
      order by d.event_sequence desc
      limit 1
    ),
    jsonb_build_object('ok', true, 'decision', 'none')
  );
$function$;

-- This resolver returns only server-side source material. It does not create
-- projections or learner records. Ambiguous mappings intentionally return null.
create or replace function public.resolve_r42_universal_evidence_inputs_v1(
  p_user_id uuid,
  p_event_id uuid,
  p_tenant_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_event public.learning_evidence_events%rowtype;
  v_consent jsonb;
  v_identity jsonb;
  v_disclosure jsonb;
  v_pack jsonb;
  v_pack_hash text;
  v_crosswalk jsonb;
  v_policy jsonb;
  v_tutor jsonb;
  v_crosswalk_count integer;
begin
  if p_user_id is null or p_event_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    return jsonb_build_object('ok', false, 'found', false, 'reason_code', 'invalid_request');
  end if;

  select * into v_event
  from public.learning_evidence_events
  where id = p_event_id
    and user_id = p_user_id;

  if not found then
    return jsonb_build_object('ok', true, 'found', false);
  end if;

  select jsonb_build_object(
    'id', c.id,
    'user_id', c.user_id,
    'actor_type', c.actor_type,
    'decision', c.decision,
    'purpose', c.purpose,
    'consent_policy_version', c.consent_policy_version,
    'created_at', c.created_at,
    'isLatest', c.event_sequence = (
      select max(latest.event_sequence)
      from public.learning_record_consent_events latest
      where latest.user_id = c.user_id
    )
  )
  into v_consent
  from public.learning_record_consent_events c
  where c.id = v_event.consent_event_id
    and c.user_id = p_user_id;

  select jsonb_build_object(
    'userId', i.auth_user_id,
    'status', i.status,
    'purpose', i.purpose_id,
    'learnerRef', i.learner_ref,
    'mappingRef', i.mapping_ref,
    'keyVersion', i.key_version
  )
  into v_identity
  from private.learning_evidence_identity_refs i
  where i.auth_user_id = p_user_id
    and i.purpose_id = 'universal-learning-evidence';

  select jsonb_build_object(
    'id', d.event_id,
    'user_id', d.user_id,
    'tenant_ref', d.tenant_ref,
    'actor_user_id', d.actor_user_id,
    'actor_type', d.actor_type,
    'decision', d.decision,
    'purpose', d.purpose_id,
    'policy_ref', d.source_policy_ref,
    'policy_version', d.policy_version,
    'notice_sha256', d.notice_sha256,
    'created_at', d.created_at,
    'isLatest', d.event_sequence = (
      select max(latest.event_sequence)
      from private.learning_evidence_disclosure_events latest
      where latest.user_id = d.user_id
        and latest.tenant_ref = d.tenant_ref
    )
  )
  into v_disclosure
  from private.learning_evidence_disclosure_events d
  where d.user_id = p_user_id
    and d.tenant_ref = p_tenant_ref
  order by d.event_sequence desc
  limit 1;

  -- A later grant is not retroactive, and a later withdrawal blocks sharing.
  if coalesce(v_disclosure->>'decision', '') <> 'granted'
    or coalesce((v_disclosure->>'isLatest')::boolean, false) is false
    or (v_disclosure->>'created_at')::timestamptz > v_event.occurred_at
    or v_disclosure->>'purpose' <> 'institutional-learning-evidence-disclosure' then
    v_disclosure := null;
  end if;

  -- A current tenant learner-scope grant is independently required. This
  -- writes the current allow/deny decision to the append-only authority journal.
  if v_identity is not null and v_disclosure is not null then
    v_authority := public.authorize_tenant_capability_v1(
      p_user_id,
      p_tenant_ref,
      'learning.evidence.disclose.tenant',
      'learner',
      v_identity->>'learnerRef',
      p_event_id::text
    );
  else
    v_authority := jsonb_build_object('allowed', false, 'reason_code', 'disclosure_or_identity_missing');
  end if;

  -- The explicit disclosure event is the purpose decision; the current,
  -- exact-scope learner grant is the authority reference.
  if coalesce((v_authority->>'allowed')::boolean, false) is true
    and v_disclosure is not null then
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', v_identity->>'learnerRef',
      'decision', 'allowed',
      'current', true,
      'tenantRef', p_tenant_ref,
      'decisionRef', v_disclosure->>'id',
      'authorityRef', 'tenant-grant:' || (v_authority->>'grant_id')
    );
  else
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', coalesce(v_identity->>'learnerRef', ''),
      'decision', 'denied',
      'current', false,
      'tenantRef', p_tenant_ref,
      'decisionRef', coalesce(v_disclosure->>'id', 'disclosure-missing'),
      'authorityRef', coalesce('tenant-grant:' || (v_authority->>'grant_id'), 'authority-denied')
    );
  end if;

  select count(*) into v_crosswalk_count
  from private.learning_evidence_competency_crosswalks x
  join private.learning_evidence_domain_packs p
    on p.pack_id = x.pack_id
   and p.pack_version = x.pack_version
  where x.source_subject_area = v_event.subject_area
    and x.source_concept_key = v_event.concept_key
    and x.status = 'approved'
    and x.mapping_confidence in ('high','medium')
    and x.approved_at <= v_event.occurred_at
    and x.effective_from <= v_event.occurred_at
    and p.status = 'published'
    and p.published_at <= v_event.occurred_at
    and p.pack_manifest->>'lifecycle' in ('pilot','production')
    and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
    and exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
      where competency->>'competencyId' = x.competency_id
        and jsonb_typeof(competency->'frameworkMappings') = 'array'
        and exists (
          select 1
          from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
          where framework_mapping->>'frameworkId' = x.framework_id
            and framework_mapping->>'frameworkVersion' = x.framework_version
            and framework_mapping->>'competencyId' = x.framework_competency_id
            and framework_mapping->>'mappingConfidence' in ('high','medium')
        )
    );

  if v_crosswalk_count = 1 then
    select p.pack_manifest, p.manifest_sha256,
      jsonb_build_object(
        'status', x.status,
        'sourceSubjectArea', x.source_subject_area,
        'sourceConceptKey', x.source_concept_key,
        'packId', x.pack_id,
        'packVersion', x.pack_version,
        'competencyId', x.competency_id,
        'frameworkId', x.framework_id,
        'frameworkVersion', x.framework_version,
        'frameworkCompetencyId', x.framework_competency_id,
        'mappingConfidence', x.mapping_confidence,
        'reviewRef', x.review_ref,
        'approvedAt', x.approved_at,
        'effectiveFrom', x.effective_from
      )
    into v_pack, v_pack_hash, v_crosswalk
    from private.learning_evidence_competency_crosswalks x
    join private.learning_evidence_domain_packs p
      on p.pack_id = x.pack_id
     and p.pack_version = x.pack_version
    where x.source_subject_area = v_event.subject_area
      and x.source_concept_key = v_event.concept_key
      and x.status = 'approved'
      and x.mapping_confidence in ('high','medium')
      and x.approved_at <= v_event.occurred_at
      and x.effective_from <= v_event.occurred_at
      and p.status = 'published'
      and p.published_at <= v_event.occurred_at
      and p.pack_manifest->>'lifecycle' in ('pilot','production')
      and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
      and exists (
        select 1
        from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
        where competency->>'competencyId' = x.competency_id
          and jsonb_typeof(competency->'frameworkMappings') = 'array'
          and exists (
            select 1
            from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
            where framework_mapping->>'frameworkId' = x.framework_id
              and framework_mapping->>'frameworkVersion' = x.framework_version
              and framework_mapping->>'competencyId' = x.framework_competency_id
              and framework_mapping->>'mappingConfidence' in ('high','medium')
          )
      );
  end if;

  select jsonb_build_object(
    'status', m.status,
    'sourcePolicyRef', m.source_policy_ref,
    'purposeId', m.purpose_id,
    'policyVersion', m.policy_version,
    'reviewRef', m.review_ref,
    'approvedAt', m.approved_at,
    'effectiveFrom', m.effective_from
  )
  into v_policy
  from private.learning_evidence_purpose_policy_mappings m
  where m.source_policy_ref = v_disclosure->>'policy_ref'
    and m.purpose_id = 'institutional-learning-evidence-disclosure'
    and m.status = 'approved'
    and m.approved_at <= (v_disclosure->>'created_at')::timestamptz
    and m.effective_from <= (v_disclosure->>'created_at')::timestamptz;

  select jsonb_build_object(
    'verified', true,
    'source', 'tutor',
    'policyVersion', t.policy_version,
    'policyRef', t.policy_ref,
    'executionRef', t.execution_ref
  )
  into v_tutor
  from private.learning_evidence_tutor_policy_provenance t
  where t.event_id = v_event.id
    and t.user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sourceEvent', to_jsonb(v_event),
    'consentDecision', v_consent,
    'identityMapping', v_identity,
    'tenantDisclosure', v_disclosure,
    'tenantAuthority', v_authority,
    'domainPack', v_pack,
    'domainPackSha256', v_pack_hash,
    'competencyMapping', v_crosswalk,
    'crosswalkAmbiguous', v_crosswalk_count > 1,
    'purposePolicyMapping', v_policy,
    'tutorProvenance', v_tutor
  );
end;
$function$;

-- All RPCs are internal service boundaries. The browser cannot execute them.
revoke all on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) from public, anon, authenticated;
revoke all on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  from public, anon, authenticated;
revoke all on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  from public, anon, authenticated;

grant execute on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) to service_role;
grant execute on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  to service_role;
grant execute on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  to service_role;

commit;
),
  notice_text text not null
    check (char_length(btrim(notice_text)) between 1 and 20000),
  status text not null default 'pending_review'
    check (status in ('pending_review','approved','withdrawn')),
  review_ref text
    check (review_ref is null or review_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  approved_at timestamptz,
  effective_from timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_purpose_policy_approval_complete
    check (
      status <> 'approved'
      or (
        review_ref is not null
        and approved_at is not null
        and effective_from is not null
      )
    )
);

-- Immutable event-time Tutor provenance. Legacy R42 events that predate this
-- table intentionally have no row and cannot pass the Universal bridge.
alter table public.learning_evidence_events
  add constraint learning_evidence_events_id_user_unique unique (id, user_id);

create table if not exists private.learning_evidence_tutor_policy_provenance (
  event_id uuid primary key,
  user_id uuid not null,
  policy_version text not null
    check (policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  policy_ref text not null
    check (policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  execution_ref text not null
    check (execution_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'),
  captured_at timestamptz not null default clock_timestamp(),
  constraint learning_evidence_tutor_policy_event_user_fkey
    foreign key (event_id, user_id)
    references public.learning_evidence_events(id, user_id)
    on delete cascade
);

-- Capture the policy snapshot that issued the assessment question. The
-- completion RPC inserts the evidence event while the same assessment session
-- is still active, so this trigger attaches source provenance atomically.
alter table public.learning_assessment_sessions
  add column if not exists tutor_policy_version text,
  add column if not exists tutor_policy_ref text,
  add column if not exists tutor_execution_ref text;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.learning_assessment_sessions'::regclass
      and conname = 'learning_assessment_sessions_tutor_policy_pair'
  ) then
    alter table public.learning_assessment_sessions
      add constraint learning_assessment_sessions_tutor_policy_pair check (
        (
          tutor_policy_version is null
          and tutor_policy_ref is null
          and tutor_execution_ref is null
        )
        or (
          tutor_policy_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'
          and tutor_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
          and tutor_execution_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
        )
      );
  end if;
end
$migration$;

create or replace function private.clear_tutor_policy_on_assessment_reissue()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.assessment_id is distinct from old.assessment_id
    or new.consent_event_id is distinct from old.consent_event_id
    or new.issued_at is distinct from old.issued_at then
    new.tutor_policy_version := null;
    new.tutor_policy_ref := null;
    new.tutor_execution_ref := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists learning_assessment_clear_tutor_policy
  on public.learning_assessment_sessions;
create trigger learning_assessment_clear_tutor_policy
before update on public.learning_assessment_sessions
for each row
execute function private.clear_tutor_policy_on_assessment_reissue();

create or replace function public.issue_learning_assessment_v2(
  p_user_id uuid,
  p_thread_id text,
  p_assessment_id uuid,
  p_consent_event_id uuid,
  p_subject_area text,
  p_concept_key text,
  p_concept text,
  p_path_id text,
  p_question_sha256 text,
  p_assessment_key text,
  p_context_key text,
  p_support_seen boolean,
  p_supersedes_assessment_id uuid,
  p_tutor_policy_version text,
  p_tutor_policy_ref text,
  p_tutor_execution_ref text
)
returns table(issued boolean, assessment_id uuid)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_issued boolean;
  v_assessment_id uuid;
begin
  if p_tutor_policy_version is null
    or p_tutor_policy_version !~ '^[0-9]+\.[0-9]+\.[0-9]+$'
    or p_tutor_policy_ref is null
    or p_tutor_policy_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    or p_tutor_execution_ref is null
    or p_tutor_execution_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    raise exception using errcode = '22023',
      message = 'Invalid Tutor policy provenance';
  end if;

  select issued, assessment_id
    into v_issued, v_assessment_id
  from public.issue_learning_assessment(
    p_user_id,
    p_thread_id,
    p_assessment_id,
    p_consent_event_id,
    p_subject_area,
    p_concept_key,
    p_concept,
    p_path_id,
    p_question_sha256,
    p_assessment_key,
    p_context_key,
    p_support_seen,
    p_supersedes_assessment_id
  );

  if coalesce(v_issued, false) is false then
    return query select false, null::uuid;
    return;
  end if;

  update public.learning_assessment_sessions
  set tutor_policy_version = p_tutor_policy_version,
      tutor_policy_ref = p_tutor_policy_ref,
      tutor_execution_ref = p_tutor_execution_ref
  where user_id = p_user_id
    and thread_id = p_thread_id
    and assessment_id = p_assessment_id
    and status = 'active';

  if not found then
    raise exception using errcode = '40001',
      message = 'Assessment policy provenance could not be attached';
  end if;

  return query select true, p_assessment_id;
end;
$function$;

revoke all on function public.issue_learning_assessment_v2(
  uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid,text,text,text
) from public, anon, authenticated;
grant execute on function public.issue_learning_assessment_v2(
  uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid,text,text,text
) to service_role;

create or replace function private.capture_tutor_policy_provenance()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_session public.learning_assessment_sessions%rowtype;
begin
  select * into v_session
  from public.learning_assessment_sessions
  where user_id = new.user_id
    and thread_id = new.thread_id
    and consent_event_id = new.consent_event_id
    and status = 'active';

  if found
    and v_session.tutor_policy_version is not null
    and v_session.tutor_policy_ref is not null
    and v_session.tutor_execution_ref is not null then
    insert into private.learning_evidence_tutor_policy_provenance(
      event_id, user_id, policy_version, policy_ref, execution_ref
    ) values (
      new.id, new.user_id,
      v_session.tutor_policy_version,
      v_session.tutor_policy_ref,
      v_session.tutor_execution_ref
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists learning_evidence_capture_tutor_policy
  on public.learning_evidence_events;
create trigger learning_evidence_capture_tutor_policy
after insert on public.learning_evidence_events
for each row
execute function private.capture_tutor_policy_provenance();

-- All registries are private, RLS-enabled, and service-role-only.
alter table private.learning_evidence_identity_refs enable row level security;
alter table private.learning_evidence_disclosure_events enable row level security;
alter table private.learning_evidence_domain_packs enable row level security;
alter table private.learning_evidence_competency_crosswalks enable row level security;
alter table private.learning_evidence_purpose_policy_mappings enable row level security;
alter table private.learning_evidence_tutor_policy_provenance enable row level security;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

revoke all on private.learning_evidence_identity_refs
  from public, anon, authenticated;
revoke all on private.learning_evidence_disclosure_events
  from public, anon, authenticated;
revoke all on private.learning_evidence_domain_packs
  from public, anon, authenticated;
revoke all on private.learning_evidence_competency_crosswalks
  from public, anon, authenticated;
revoke all on private.learning_evidence_purpose_policy_mappings
  from public, anon, authenticated;
revoke all on private.learning_evidence_tutor_policy_provenance
  from public, anon, authenticated;

grant select, insert, update on private.learning_evidence_identity_refs to service_role;
grant select, insert on private.learning_evidence_disclosure_events to service_role;
grant select, insert, update on private.learning_evidence_domain_packs to service_role;
grant select, insert, update on private.learning_evidence_competency_crosswalks to service_role;
grant select, insert, update on private.learning_evidence_purpose_policy_mappings to service_role;
grant select, insert on private.learning_evidence_tutor_policy_provenance to service_role;

revoke update, delete, truncate, references, trigger
  on private.learning_evidence_disclosure_events from service_role;
revoke update, delete, truncate, references, trigger
  on private.learning_evidence_tutor_policy_provenance from service_role;

grant usage, select on sequence private.learning_evidence_disclosure_events_event_sequence_seq
  to service_role;

-- Create a disclosure decision only after re-checking current collection
-- consent, eligibility, tenant membership/capability, and the exact approved
-- disclosure notice. Withdrawal is always available to the same user after
-- a prior self-grant, even when membership or eligibility later changes.
create or replace function public.append_learning_evidence_disclosure_decision_v1(
  p_user_id uuid,
  p_tenant_ref text,
  p_decision text,
  p_policy_ref text,
  p_policy_version text,
  p_notice_sha256 text,
  p_idempotency_key uuid,
  p_correlation_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_existing private.learning_evidence_disclosure_events%rowtype;
  v_latest private.learning_evidence_disclosure_events%rowtype;
  v_policy private.learning_evidence_purpose_policy_mappings%rowtype;
  v_identity private.learning_evidence_identity_refs%rowtype;
  v_tenant private.tenant_registry%rowtype;
  v_collection public.learning_record_consent_events%rowtype;
  v_authority jsonb;
  v_new_id uuid;
  v_has_latest boolean := false;
begin
  if p_user_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$'
    or p_decision is null
    or p_decision not in ('granted','withdrawn')
    or p_idempotency_key is null
    or p_correlation_ref is null
    or p_correlation_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    return jsonb_build_object('ok', false, 'reason_code', 'invalid_request');
  end if;

  -- Serialize grant, withdrawal and replay for this exact subject/tenant pair.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || '|' || p_tenant_ref, 0)
  );

  select * into v_existing
  from private.learning_evidence_disclosure_events
  where user_id = p_user_id
    and tenant_ref = p_tenant_ref
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.decision is distinct from p_decision
      or (p_decision = 'granted' and (
        v_existing.source_policy_ref is distinct from p_policy_ref
        or v_existing.policy_version is distinct from p_policy_version
        or v_existing.notice_sha256 is distinct from p_notice_sha256
      )) then
      return jsonb_build_object('ok', false, 'reason_code', 'idempotency_key_reused');
    end if;
    return jsonb_build_object(
      'ok', true,
      'decision_ref', v_existing.event_id,
      'decision', v_existing.decision,
      'replayed', true
    );
  end if;

  select * into v_latest
  from private.learning_evidence_disclosure_events
  where user_id = p_user_id
    and tenant_ref = p_tenant_ref
  order by event_sequence desc
  limit 1;
  v_has_latest := found;

  if p_decision = 'withdrawn' then
    if not found or v_latest.decision <> 'granted' then
      return jsonb_build_object('ok', false, 'reason_code', 'no_active_disclosure_grant');
    end if;

    insert into private.learning_evidence_disclosure_events(
      user_id, tenant_ref, actor_user_id, actor_type, decision, purpose_id,
      source_policy_ref, policy_version, notice_sha256, idempotency_key
    ) values (
      p_user_id, p_tenant_ref, p_user_id, 'self', 'withdrawn',
      'institutional-learning-evidence-disclosure',
      v_latest.source_policy_ref, v_latest.policy_version,
      v_latest.notice_sha256, p_idempotency_key
    )
    returning event_id into v_new_id;

    return jsonb_build_object(
      'ok', true, 'decision_ref', v_new_id, 'decision', 'withdrawn', 'replayed', false
    );
  end if;

  select * into v_policy
  from private.learning_evidence_purpose_policy_mappings
  where source_policy_ref = p_policy_ref
    and purpose_id = 'institutional-learning-evidence-disclosure'
    and policy_version = p_policy_version
    and notice_sha256 = p_notice_sha256
    and status = 'approved'
    and approved_at <= clock_timestamp()
    and effective_from <= clock_timestamp();

  if not found then
    return jsonb_build_object('ok', false, 'reason_code', 'disclosure_policy_not_approved');
  end if;

  select * into v_tenant
  from private.tenant_registry
  where tenant_ref = p_tenant_ref
    and status = 'active'
    and verification_status = 'verified';

  if not found then
    return jsonb_build_object('ok', false, 'reason_code', 'tenant_not_active');
  end if;

  select * into v_identity
  from private.learning_evidence_identity_refs
  where auth_user_id = p_user_id
    and purpose_id = 'universal-learning-evidence'
    and status = 'active';

  if not found then
    return jsonb_build_object('ok', false, 'reason_code', 'learner_identity_mapping_missing');
  end if;

  -- The caller verifies current eligibility through Supabase Auth before this
  -- service-role-only RPC; the database independently rechecks the ledger.

  select * into v_collection
  from public.learning_record_consent_events
  where user_id = p_user_id
  order by event_sequence desc
  limit 1;

  if not found
    or v_collection.actor_user_id <> p_user_id
    or v_collection.actor_type <> 'self'
    or v_collection.decision <> 'granted'
    or v_collection.purpose <> 'longitudinal_learning_evidence'
    or v_collection.consent_policy_version <> 'r42-learning-record-v1'
    or v_collection.eligibility_policy_version <> 'r42-eligibility-v1'
    or v_collection.eligibility_reference_id is null
    or v_collection.schema_version <> 1
    or v_collection.notice_sha256 !~ '^[0-9a-fA-F]{64}
    return jsonb_build_object('ok', false, 'reason_code', 'collection_consent_not_current');
  end if;

  v_authority := public.authorize_tenant_capability_v1(
    p_user_id,
    p_tenant_ref,
    'learning.evidence.disclose.tenant',
    'learner',
    v_identity.learner_ref,
    p_correlation_ref
  );

  if coalesce((v_authority->>'allowed')::boolean, false) is false then
    return jsonb_build_object(
      'ok', false,
      'reason_code', 'tenant_disclosure_capability_denied',
      'authority_reason_code', v_authority->>'reason_code'
    );
  end if;

  if v_has_latest
    and v_latest.decision = 'granted'
    and v_latest.source_policy_ref = p_policy_ref
    and v_latest.policy_version = p_policy_version
    and v_latest.notice_sha256 = p_notice_sha256 then
    return jsonb_build_object(
      'ok', true,
      'decision_ref', v_latest.event_id,
      'decision', 'granted',
      'already_granted', true
    );
  end if;

  insert into private.learning_evidence_disclosure_events(
    user_id, tenant_ref, actor_user_id, actor_type, decision, purpose_id,
    source_policy_ref, policy_version, notice_sha256, idempotency_key
  ) values (
    p_user_id, p_tenant_ref, p_user_id, 'self', 'granted',
    'institutional-learning-evidence-disclosure',
    p_policy_ref, p_policy_version, p_notice_sha256, p_idempotency_key
  )
  returning event_id into v_new_id;

  return jsonb_build_object(
    'ok', true, 'decision_ref', v_new_id, 'decision', 'granted', 'replayed', false
  );
end;
$function$;

create or replace function public.get_learning_evidence_disclosure_status_v1(
  p_user_id uuid,
  p_tenant_ref text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'ok', true,
        'decision_ref', d.event_id,
        'decision', d.decision,
        'purpose_id', d.purpose_id,
        'created_at', d.created_at
      )
      from private.learning_evidence_disclosure_events d
      where d.user_id = p_user_id
        and d.tenant_ref = p_tenant_ref
      order by d.event_sequence desc
      limit 1
    ),
    jsonb_build_object('ok', true, 'decision', 'none')
  );
$function$;

-- This resolver returns only server-side source material. It does not create
-- projections or learner records. Ambiguous mappings intentionally return null.
create or replace function public.resolve_r42_universal_evidence_inputs_v1(
  p_user_id uuid,
  p_event_id uuid,
  p_tenant_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_event public.learning_evidence_events%rowtype;
  v_consent jsonb;
  v_identity jsonb;
  v_disclosure jsonb;
  v_pack jsonb;
  v_pack_hash text;
  v_crosswalk jsonb;
  v_policy jsonb;
  v_tutor jsonb;
  v_crosswalk_count integer;
begin
  if p_user_id is null or p_event_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    return jsonb_build_object('ok', false, 'found', false, 'reason_code', 'invalid_request');
  end if;

  select * into v_event
  from public.learning_evidence_events
  where id = p_event_id
    and user_id = p_user_id;

  if not found then
    return jsonb_build_object('ok', true, 'found', false);
  end if;

  select jsonb_build_object(
    'id', c.id,
    'user_id', c.user_id,
    'actor_type', c.actor_type,
    'decision', c.decision,
    'purpose', c.purpose,
    'consent_policy_version', c.consent_policy_version,
    'created_at', c.created_at,
    'isLatest', c.event_sequence = (
      select max(latest.event_sequence)
      from public.learning_record_consent_events latest
      where latest.user_id = c.user_id
    )
  )
  into v_consent
  from public.learning_record_consent_events c
  where c.id = v_event.consent_event_id
    and c.user_id = p_user_id;

  select jsonb_build_object(
    'userId', i.auth_user_id,
    'status', i.status,
    'purpose', i.purpose_id,
    'learnerRef', i.learner_ref,
    'mappingRef', i.mapping_ref,
    'keyVersion', i.key_version
  )
  into v_identity
  from private.learning_evidence_identity_refs i
  where i.auth_user_id = p_user_id
    and i.purpose_id = 'universal-learning-evidence';

  select jsonb_build_object(
    'id', d.event_id,
    'user_id', d.user_id,
    'tenant_ref', d.tenant_ref,
    'actor_user_id', d.actor_user_id,
    'actor_type', d.actor_type,
    'decision', d.decision,
    'purpose', d.purpose_id,
    'policy_ref', d.source_policy_ref,
    'policy_version', d.policy_version,
    'notice_sha256', d.notice_sha256,
    'created_at', d.created_at,
    'isLatest', d.event_sequence = (
      select max(latest.event_sequence)
      from private.learning_evidence_disclosure_events latest
      where latest.user_id = d.user_id
        and latest.tenant_ref = d.tenant_ref
    )
  )
  into v_disclosure
  from private.learning_evidence_disclosure_events d
  where d.user_id = p_user_id
    and d.tenant_ref = p_tenant_ref
  order by d.event_sequence desc
  limit 1;

  -- A later grant is not retroactive, and a later withdrawal blocks sharing.
  if coalesce(v_disclosure->>'decision', '') <> 'granted'
    or coalesce((v_disclosure->>'isLatest')::boolean, false) is false
    or (v_disclosure->>'created_at')::timestamptz > v_event.occurred_at
    or v_disclosure->>'purpose' <> 'institutional-learning-evidence-disclosure' then
    v_disclosure := null;
  end if;

  -- A current tenant learner-scope grant is independently required. This
  -- writes the current allow/deny decision to the append-only authority journal.
  if v_identity is not null and v_disclosure is not null then
    v_authority := public.authorize_tenant_capability_v1(
      p_user_id,
      p_tenant_ref,
      'learning.evidence.disclose.tenant',
      'learner',
      v_identity->>'learnerRef',
      p_event_id::text
    );
  else
    v_authority := jsonb_build_object('allowed', false, 'reason_code', 'disclosure_or_identity_missing');
  end if;

  -- The explicit disclosure event is the purpose decision; the current,
  -- exact-scope learner grant is the authority reference.
  if coalesce((v_authority->>'allowed')::boolean, false) is true
    and v_disclosure is not null then
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', v_identity->>'learnerRef',
      'decision', 'allowed',
      'current', true,
      'tenantRef', p_tenant_ref,
      'decisionRef', v_disclosure->>'id',
      'authorityRef', 'tenant-grant:' || (v_authority->>'grant_id')
    );
  else
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', coalesce(v_identity->>'learnerRef', ''),
      'decision', 'denied',
      'current', false,
      'tenantRef', p_tenant_ref,
      'decisionRef', coalesce(v_disclosure->>'id', 'disclosure-missing'),
      'authorityRef', coalesce('tenant-grant:' || (v_authority->>'grant_id'), 'authority-denied')
    );
  end if;

  select count(*) into v_crosswalk_count
  from private.learning_evidence_competency_crosswalks x
  join private.learning_evidence_domain_packs p
    on p.pack_id = x.pack_id
   and p.pack_version = x.pack_version
  where x.source_subject_area = v_event.subject_area
    and x.source_concept_key = v_event.concept_key
    and x.status = 'approved'
    and x.mapping_confidence in ('high','medium')
    and x.approved_at <= v_event.occurred_at
    and x.effective_from <= v_event.occurred_at
    and p.status = 'published'
    and p.published_at <= v_event.occurred_at
    and p.pack_manifest->>'lifecycle' in ('pilot','production')
    and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
    and exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
      where competency->>'competencyId' = x.competency_id
        and jsonb_typeof(competency->'frameworkMappings') = 'array'
        and exists (
          select 1
          from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
          where framework_mapping->>'frameworkId' = x.framework_id
            and framework_mapping->>'frameworkVersion' = x.framework_version
            and framework_mapping->>'competencyId' = x.framework_competency_id
            and framework_mapping->>'mappingConfidence' in ('high','medium')
        )
    );

  if v_crosswalk_count = 1 then
    select p.pack_manifest, p.manifest_sha256,
      jsonb_build_object(
        'status', x.status,
        'sourceSubjectArea', x.source_subject_area,
        'sourceConceptKey', x.source_concept_key,
        'packId', x.pack_id,
        'packVersion', x.pack_version,
        'competencyId', x.competency_id,
        'frameworkId', x.framework_id,
        'frameworkVersion', x.framework_version,
        'frameworkCompetencyId', x.framework_competency_id,
        'mappingConfidence', x.mapping_confidence,
        'reviewRef', x.review_ref,
        'approvedAt', x.approved_at,
        'effectiveFrom', x.effective_from
      )
    into v_pack, v_pack_hash, v_crosswalk
    from private.learning_evidence_competency_crosswalks x
    join private.learning_evidence_domain_packs p
      on p.pack_id = x.pack_id
     and p.pack_version = x.pack_version
    where x.source_subject_area = v_event.subject_area
      and x.source_concept_key = v_event.concept_key
      and x.status = 'approved'
      and x.mapping_confidence in ('high','medium')
      and x.approved_at <= v_event.occurred_at
      and x.effective_from <= v_event.occurred_at
      and p.status = 'published'
      and p.published_at <= v_event.occurred_at
      and p.pack_manifest->>'lifecycle' in ('pilot','production')
      and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
      and exists (
        select 1
        from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
        where competency->>'competencyId' = x.competency_id
          and jsonb_typeof(competency->'frameworkMappings') = 'array'
          and exists (
            select 1
            from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
            where framework_mapping->>'frameworkId' = x.framework_id
              and framework_mapping->>'frameworkVersion' = x.framework_version
              and framework_mapping->>'competencyId' = x.framework_competency_id
              and framework_mapping->>'mappingConfidence' in ('high','medium')
          )
      );
  end if;

  select jsonb_build_object(
    'status', m.status,
    'sourcePolicyRef', m.source_policy_ref,
    'purposeId', m.purpose_id,
    'policyVersion', m.policy_version,
    'reviewRef', m.review_ref,
    'approvedAt', m.approved_at,
    'effectiveFrom', m.effective_from
  )
  into v_policy
  from private.learning_evidence_purpose_policy_mappings m
  where m.source_policy_ref = v_disclosure->>'policy_ref'
    and m.purpose_id = 'institutional-learning-evidence-disclosure'
    and m.status = 'approved'
    and m.approved_at <= (v_disclosure->>'created_at')::timestamptz
    and m.effective_from <= (v_disclosure->>'created_at')::timestamptz;

  select jsonb_build_object(
    'verified', true,
    'source', 'tutor',
    'policyVersion', t.policy_version,
    'policyRef', t.policy_ref,
    'executionRef', t.execution_ref
  )
  into v_tutor
  from private.learning_evidence_tutor_policy_provenance t
  where t.event_id = v_event.id
    and t.user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sourceEvent', to_jsonb(v_event),
    'consentDecision', v_consent,
    'identityMapping', v_identity,
    'tenantDisclosure', v_disclosure,
    'tenantAuthority', v_authority,
    'domainPack', v_pack,
    'domainPackSha256', v_pack_hash,
    'competencyMapping', v_crosswalk,
    'crosswalkAmbiguous', v_crosswalk_count > 1,
    'purposePolicyMapping', v_policy,
    'tutorProvenance', v_tutor
  );
end;
$function$;

-- All RPCs are internal service boundaries. The browser cannot execute them.
revoke all on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) from public, anon, authenticated;
revoke all on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  from public, anon, authenticated;
revoke all on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  from public, anon, authenticated;

grant execute on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) to service_role;
grant execute on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  to service_role;
grant execute on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  to service_role;

commit;

    or v_collection.created_at > clock_timestamp() then
    return jsonb_build_object('ok', false, 'reason_code', 'collection_consent_not_current');
  end if;

  v_authority := public.authorize_tenant_capability_v1(
    p_user_id,
    p_tenant_ref,
    'learning.evidence.disclose.tenant',
    'learner',
    v_identity.learner_ref,
    p_correlation_ref
  );

  if coalesce((v_authority->>'allowed')::boolean, false) is false then
    return jsonb_build_object(
      'ok', false,
      'reason_code', 'tenant_disclosure_capability_denied',
      'authority_reason_code', v_authority->>'reason_code'
    );
  end if;

  if v_has_latest and v_latest.decision = 'granted' then
    return jsonb_build_object(
      'ok', true,
      'decision_ref', v_latest.event_id,
      'decision', 'granted',
      'already_granted', true
    );
  end if;

  insert into private.learning_evidence_disclosure_events(
    user_id, tenant_ref, actor_user_id, actor_type, decision, purpose_id,
    source_policy_ref, policy_version, notice_sha256, idempotency_key
  ) values (
    p_user_id, p_tenant_ref, p_user_id, 'self', 'granted',
    'institutional-learning-evidence-disclosure',
    p_policy_ref, p_policy_version, p_notice_sha256, p_idempotency_key
  )
  returning event_id into v_new_id;

  return jsonb_build_object(
    'ok', true, 'decision_ref', v_new_id, 'decision', 'granted', 'replayed', false
  );
end;
$function$;

create or replace function public.get_learning_evidence_disclosure_status_v1(
  p_user_id uuid,
  p_tenant_ref text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'ok', true,
        'decision_ref', d.event_id,
        'decision', d.decision,
        'purpose_id', d.purpose_id,
        'created_at', d.created_at
      )
      from private.learning_evidence_disclosure_events d
      where d.user_id = p_user_id
        and d.tenant_ref = p_tenant_ref
      order by d.event_sequence desc
      limit 1
    ),
    jsonb_build_object('ok', true, 'decision', 'none')
  );
$function$;

-- This resolver returns only server-side source material. It does not create
-- projections or learner records. Ambiguous mappings intentionally return null.
create or replace function public.resolve_r42_universal_evidence_inputs_v1(
  p_user_id uuid,
  p_event_id uuid,
  p_tenant_ref text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_event public.learning_evidence_events%rowtype;
  v_consent jsonb;
  v_identity jsonb;
  v_disclosure jsonb;
  v_pack jsonb;
  v_pack_hash text;
  v_crosswalk jsonb;
  v_policy jsonb;
  v_tutor jsonb;
  v_crosswalk_count integer;
begin
  if p_user_id is null or p_event_id is null
    or p_tenant_ref is null
    or p_tenant_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$' then
    return jsonb_build_object('ok', false, 'found', false, 'reason_code', 'invalid_request');
  end if;

  select * into v_event
  from public.learning_evidence_events
  where id = p_event_id
    and user_id = p_user_id;

  if not found then
    return jsonb_build_object('ok', true, 'found', false);
  end if;

  select jsonb_build_object(
    'id', c.id,
    'user_id', c.user_id,
    'actor_type', c.actor_type,
    'decision', c.decision,
    'purpose', c.purpose,
    'consent_policy_version', c.consent_policy_version,
    'created_at', c.created_at,
    'isLatest', c.event_sequence = (
      select max(latest.event_sequence)
      from public.learning_record_consent_events latest
      where latest.user_id = c.user_id
    )
  )
  into v_consent
  from public.learning_record_consent_events c
  where c.id = v_event.consent_event_id
    and c.user_id = p_user_id;

  select jsonb_build_object(
    'userId', i.auth_user_id,
    'status', i.status,
    'purpose', i.purpose_id,
    'learnerRef', i.learner_ref,
    'mappingRef', i.mapping_ref,
    'keyVersion', i.key_version
  )
  into v_identity
  from private.learning_evidence_identity_refs i
  where i.auth_user_id = p_user_id
    and i.purpose_id = 'universal-learning-evidence';

  select jsonb_build_object(
    'id', d.event_id,
    'user_id', d.user_id,
    'tenant_ref', d.tenant_ref,
    'actor_user_id', d.actor_user_id,
    'actor_type', d.actor_type,
    'decision', d.decision,
    'purpose', d.purpose_id,
    'policy_ref', d.source_policy_ref,
    'policy_version', d.policy_version,
    'notice_sha256', d.notice_sha256,
    'created_at', d.created_at,
    'isLatest', d.event_sequence = (
      select max(latest.event_sequence)
      from private.learning_evidence_disclosure_events latest
      where latest.user_id = d.user_id
        and latest.tenant_ref = d.tenant_ref
    )
  )
  into v_disclosure
  from private.learning_evidence_disclosure_events d
  where d.user_id = p_user_id
    and d.tenant_ref = p_tenant_ref
  order by d.event_sequence desc
  limit 1;

  -- A later grant is not retroactive, and a later withdrawal blocks sharing.
  if coalesce(v_disclosure->>'decision', '') <> 'granted'
    or coalesce((v_disclosure->>'isLatest')::boolean, false) is false
    or (v_disclosure->>'created_at')::timestamptz > v_event.occurred_at
    or v_disclosure->>'purpose' <> 'institutional-learning-evidence-disclosure' then
    v_disclosure := null;
  end if;

  -- A current tenant learner-scope grant is independently required. This
  -- writes the current allow/deny decision to the append-only authority journal.
  if v_identity is not null and v_disclosure is not null then
    v_authority := public.authorize_tenant_capability_v1(
      p_user_id,
      p_tenant_ref,
      'learning.evidence.disclose.tenant',
      'learner',
      v_identity->>'learnerRef',
      p_event_id::text
    );
  else
    v_authority := jsonb_build_object('allowed', false, 'reason_code', 'disclosure_or_identity_missing');
  end if;

  -- The explicit disclosure event is the purpose decision; the current,
  -- exact-scope learner grant is the authority reference.
  if coalesce((v_authority->>'allowed')::boolean, false) is true
    and v_disclosure is not null then
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', v_identity->>'learnerRef',
      'decision', 'allowed',
      'current', true,
      'tenantRef', p_tenant_ref,
      'decisionRef', v_disclosure->>'id',
      'authorityRef', 'tenant-grant:' || (v_authority->>'grant_id')
    );
  else
    v_authority := jsonb_build_object(
      'subjectUserId', p_user_id,
      'learnerRef', coalesce(v_identity->>'learnerRef', ''),
      'decision', 'denied',
      'current', false,
      'tenantRef', p_tenant_ref,
      'decisionRef', coalesce(v_disclosure->>'id', 'disclosure-missing'),
      'authorityRef', coalesce('tenant-grant:' || (v_authority->>'grant_id'), 'authority-denied')
    );
  end if;

  select count(*) into v_crosswalk_count
  from private.learning_evidence_competency_crosswalks x
  join private.learning_evidence_domain_packs p
    on p.pack_id = x.pack_id
   and p.pack_version = x.pack_version
  where x.source_subject_area = v_event.subject_area
    and x.source_concept_key = v_event.concept_key
    and x.status = 'approved'
    and x.mapping_confidence in ('high','medium')
    and x.approved_at <= v_event.occurred_at
    and x.effective_from <= v_event.occurred_at
    and p.status = 'published'
    and p.published_at <= v_event.occurred_at
    and p.pack_manifest->>'lifecycle' in ('pilot','production')
    and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
    and exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
      where competency->>'competencyId' = x.competency_id
        and jsonb_typeof(competency->'frameworkMappings') = 'array'
        and exists (
          select 1
          from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
          where framework_mapping->>'frameworkId' = x.framework_id
            and framework_mapping->>'frameworkVersion' = x.framework_version
            and framework_mapping->>'competencyId' = x.framework_competency_id
            and framework_mapping->>'mappingConfidence' in ('high','medium')
        )
    );

  if v_crosswalk_count = 1 then
    select p.pack_manifest, p.manifest_sha256,
      jsonb_build_object(
        'status', x.status,
        'sourceSubjectArea', x.source_subject_area,
        'sourceConceptKey', x.source_concept_key,
        'packId', x.pack_id,
        'packVersion', x.pack_version,
        'competencyId', x.competency_id,
        'frameworkId', x.framework_id,
        'frameworkVersion', x.framework_version,
        'frameworkCompetencyId', x.framework_competency_id,
        'mappingConfidence', x.mapping_confidence,
        'reviewRef', x.review_ref,
        'approvedAt', x.approved_at,
        'effectiveFrom', x.effective_from
      )
    into v_pack, v_pack_hash, v_crosswalk
    from private.learning_evidence_competency_crosswalks x
    join private.learning_evidence_domain_packs p
      on p.pack_id = x.pack_id
     and p.pack_version = x.pack_version
    where x.source_subject_area = v_event.subject_area
      and x.source_concept_key = v_event.concept_key
      and x.status = 'approved'
      and x.mapping_confidence in ('high','medium')
      and x.approved_at <= v_event.occurred_at
      and x.effective_from <= v_event.occurred_at
      and p.status = 'published'
      and p.published_at <= v_event.occurred_at
      and p.pack_manifest->>'lifecycle' in ('pilot','production')
      and jsonb_typeof(p.pack_manifest->'competencies') = 'array'
      and exists (
        select 1
        from jsonb_array_elements(
        case when jsonb_typeof(p.pack_manifest->'competencies') = 'array'
          then p.pack_manifest->'competencies' else '[]'::jsonb end
      ) competency
        where competency->>'competencyId' = x.competency_id
          and jsonb_typeof(competency->'frameworkMappings') = 'array'
          and exists (
            select 1
            from jsonb_array_elements(
          case when jsonb_typeof(competency->'frameworkMappings') = 'array'
            then competency->'frameworkMappings' else '[]'::jsonb end
        ) framework_mapping
            where framework_mapping->>'frameworkId' = x.framework_id
              and framework_mapping->>'frameworkVersion' = x.framework_version
              and framework_mapping->>'competencyId' = x.framework_competency_id
              and framework_mapping->>'mappingConfidence' in ('high','medium')
          )
      );
  end if;

  select jsonb_build_object(
    'status', m.status,
    'sourcePolicyRef', m.source_policy_ref,
    'purposeId', m.purpose_id,
    'policyVersion', m.policy_version,
    'reviewRef', m.review_ref,
    'approvedAt', m.approved_at,
    'effectiveFrom', m.effective_from
  )
  into v_policy
  from private.learning_evidence_purpose_policy_mappings m
  where m.source_policy_ref = v_disclosure->>'policy_ref'
    and m.purpose_id = 'institutional-learning-evidence-disclosure'
    and m.status = 'approved'
    and m.approved_at <= (v_disclosure->>'created_at')::timestamptz
    and m.effective_from <= (v_disclosure->>'created_at')::timestamptz;

  select jsonb_build_object(
    'verified', true,
    'source', 'tutor',
    'policyVersion', t.policy_version,
    'policyRef', t.policy_ref,
    'executionRef', t.execution_ref
  )
  into v_tutor
  from private.learning_evidence_tutor_policy_provenance t
  where t.event_id = v_event.id
    and t.user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sourceEvent', to_jsonb(v_event),
    'consentDecision', v_consent,
    'identityMapping', v_identity,
    'tenantDisclosure', v_disclosure,
    'tenantAuthority', v_authority,
    'domainPack', v_pack,
    'domainPackSha256', v_pack_hash,
    'competencyMapping', v_crosswalk,
    'crosswalkAmbiguous', v_crosswalk_count > 1,
    'purposePolicyMapping', v_policy,
    'tutorProvenance', v_tutor
  );
end;
$function$;

-- All RPCs are internal service boundaries. The browser cannot execute them.
revoke all on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) from public, anon, authenticated;
revoke all on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  from public, anon, authenticated;
revoke all on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  from public, anon, authenticated;

grant execute on function public.append_learning_evidence_disclosure_decision_v1(
  uuid,text,text,text,text,text,uuid,text
) to service_role;
grant execute on function public.get_learning_evidence_disclosure_status_v1(uuid,text)
  to service_role;
grant execute on function public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)
  to service_role;

commit;
