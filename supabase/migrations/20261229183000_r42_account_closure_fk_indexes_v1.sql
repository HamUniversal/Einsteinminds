-- Add btree coverage for five account-closure foreign keys identified by
-- the production Supabase Performance Advisor on 29 December 2026.
-- Additive only: no data changes, no runtime activation, no table rewrite.
CREATE INDEX IF NOT EXISTS account_closure_disposition_events_closure_category_idx
  ON private.account_closure_disposition_events (closure_id, category_key);

CREATE INDEX IF NOT EXISTS account_closure_dispositions_category_idx
  ON private.account_closure_dispositions (category_key);

CREATE INDEX IF NOT EXISTS account_closure_outbox_category_idx
  ON private.account_closure_outbox (category_key);

CREATE INDEX IF NOT EXISTS account_closure_outbox_subject_idx
  ON private.account_closure_outbox (subject_ref);

CREATE INDEX IF NOT EXISTS account_closure_tombstone_sidecars_subject_idx
  ON private.account_closure_tombstone_sidecars (subject_ref);
