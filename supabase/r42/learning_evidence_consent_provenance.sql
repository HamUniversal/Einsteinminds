-- Immutable R42 evidence-to-consent linkage.
-- Safe for isolated staging only. Existing evidence rows are never assigned
-- a guessed consent reference; a non-empty legacy table fails closed and
-- requires separately reviewed, evidence-backed reconciliation.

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

  if exists (
    select 1
    from public.learning_evidence_events
    where consent_event_id is null
  ) then
    raise exception
      'R42 evidence consent migration blocked: existing rows need reviewed immutable consent provenance; no automatic backfill is permitted';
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
