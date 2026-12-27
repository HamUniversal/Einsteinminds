create index if not exists learning_assessment_sessions_consent_event_id_idx
  on public.learning_assessment_sessions(consent_event_id);

create index if not exists learning_record_consent_events_actor_user_id_idx
  on public.learning_record_consent_events(actor_user_id);