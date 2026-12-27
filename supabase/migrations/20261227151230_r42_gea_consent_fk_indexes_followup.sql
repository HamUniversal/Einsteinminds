-- Production GEA follow-up: cover the two consent-related foreign keys
-- reported by the Supabase performance advisor after the core GEA release.
-- Additive and idempotent; no records are changed.

create index if not exists learning_assessment_sessions_consent_event_id_idx
  on public.learning_assessment_sessions(consent_event_id);

create index if not exists learning_record_consent_events_actor_user_id_idx
  on public.learning_record_consent_events(actor_user_id);
