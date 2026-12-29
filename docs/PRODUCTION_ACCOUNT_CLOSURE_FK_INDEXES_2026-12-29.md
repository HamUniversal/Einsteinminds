# Production R42 account-closure foreign-key indexes — 29 December 2026

## Production finding

The read-only Supabase Performance Advisor reported five unindexed foreign keys on the newly deployed account-closure persistence tables. The live production read-back found these tables empty, and the database privileges remain backend-only.

## Additive migration candidate

Production migration `20261229122452_r42_account_closure_fk_indexes_v1` was applied on 29 December 2026 and creates five btree indexes:

- `private.account_closure_disposition_events (closure_id, category_key)`
- `private.account_closure_dispositions (category_key)`
- `private.account_closure_outbox (category_key)`
- `private.account_closure_outbox (subject_ref)`
- `private.account_closure_tombstone_sidecars (subject_ref)`

These columns match the five foreign-key definitions reported by the live production catalog. Existing indexes already cover the other closure foreign keys.

## Validation

The shared `scripts/test-r42-gea-fk-indexes.sql` fixture now verifies all 29 baseline, GEA and account-closure foreign keys have valid leading-column btree coverage. The production release workflow replays the exact 29-migration baseline plus 13 post-baseline production migrations in isolated Supabase/PostgreSQL and runs that SQL audit. Exact-head PR validation #3244 passed 118 steps, and post-merge main validation #3245 passed 118 steps. The live production migration ledger now contains 42 entries, with this exact migration recorded at version `20261229122452`.

## Safety

- The migration is additive and uses `CREATE INDEX IF NOT EXISTS`.
- It does not change rows, grants, RLS policies, RPC behavior, feature flags or worker scheduling.
- No account closure or learner-data operation is enabled.
- No account closure, worker, provider operation or learner-data workflow was activated by this migration.
