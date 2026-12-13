-- Immutable R42 evidence-to-consent linkage.
-- Staging migration uses only the append-only consent ledger for historical
-- backfill. Every legacy event must have exactly one prior same-user decision
-- and that decision must be a valid self-grant for this evidence purpose.
-- Ambiguous, cross-user, withdrawn, future-dated or otherwise invalid history
-- is rejected; never infer provenance from the mutable assessment session.

do $migration$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'learning_evidence_events'
      and column_name = 'consent_event_id'
  ) then
    alter table public.learning_evidence_events
      add column consent_event_id uuid;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.learning_record_consent_events'::regclass
      and conname = 'learning_record_consent_id_user_unique'
  ) then
    alter table public.learning_record_consent_events
      add constraint learning_record_consent_id_user_unique unique (id, user_id);
  end if;

  -- Validate any pre-populated links before attempting a backfill.
  if exists (
    select 1
    from public.learning_evidence_events e
    left join public.learning_record_consent_events c
      on c.id = e.consent_event_id
     and c.user_id = e.user_id
    where e.consent_event_id is not null
      and (
        c.id is null
        or c.decision <> 'granted'
        or c.purpose <> 'longitudinal_learning_evidence'
        or c.actor_type <> 'self'
        or c.consent_policy_version <> 'r42-learning-record-v1'
        or c.eligibility_policy_version <> 'r42-eligibility-v1'
        or c.notice_sha256 !~ '^[a-f0-9]{64}$'
        or c.eligibility_reference_id is null
        or c.created_at > e.created_at
      )
  ) then
    raise exception
      'R42 evidence consent migration blocked: a pre-populated link is not a valid same-learner prior consent grant';
  end if;

  -- Do not infer from the mutable one-row-per-thread assessment session.
  -- An unlinked event is backfillable only when exactly one consent-ledger
  -- decision existed for that learner before the event was created.
  if exists (
    select 1
    from public.learning_evidence_events e
    where e.consent_event_id is null
      and (
        (select count(*)
         from public.learning_record_consent_events c
         where c.user_id = e.user_id
           and c.created_at <= e.created_at) <> 1
        or not exists (
          select 1
          from public.learning_record_consent_events c
          where c.user_id = e.user_id
            and c.created_at <= e.created_at
            and c.decision = 'granted'
            and c.purpose = 'longitudinal_learning_evidence'
            and c.actor_type = 'self'
            and c.consent_policy_version = 'r42-learning-record-v1'
            and c.eligibility_policy_version = 'r42-eligibility-v1'
            and c.notice_sha256 ~ '^[a-f0-9]{64}$'
            and c.eligibility_reference_id is not null
        )
      )
  ) then
    raise exception
      'R42 evidence consent migration blocked: each legacy event must have exactly one prior same-user qualifying grant; review ambiguous history manually';
  end if;

  update public.learning_evidence_events e
  set consent_event_id = c.id
  from public.learning_record_consent_events c
  where e.consent_event_id is null
    and c.user_id = e.user_id
    and c.created_at <= e.created_at
    and c.decision = 'granted'
    and c.purpose = 'longitudinal_learning_evidence'
    and c.actor_type = 'self'
    and c.consent_policy_version = 'r42-learning-record-v1'
    and c.eligibility_policy_version = 'r42-eligibility-v1'
    and c.notice_sha256 ~ '^[a-f0-9]{64}$'
    and c.eligibility_reference_id is not null;

  if exists (
    select 1 from public.learning_evidence_events
    where consent_event_id is null
  ) then
    raise exception
      'R42 evidence consent migration blocked: one or more evidence rows remain without an immutable consent reference';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.learning_evidence_events'::regclass
      and conname = 'learning_evidence_events_consent_event_user_fkey'
  ) then
    alter table public.learning_evidence_events
      add constraint learning_evidence_events_consent_event_user_fkey
      foreign key (consent_event_id, user_id)
      references public.learning_record_consent_events(id, user_id)
      on delete cascade;
  end if;
end
$migration$;

alter table public.learning_evidence_events
  alter column consent_event_id set not null;

create index if not exists learning_evidence_events_consent_event_idx
  on public.learning_evidence_events(consent_event_id, user_id);
