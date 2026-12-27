# Production migration ledger recovery — 27 December 2026

## Purpose

Restore the repository's migration directory to an exact, reproducible copy of the production Supabase migration ledger. This is a source-control repair only. It does not apply SQL or modify the production database.

## Evidence and method

- The production migration ledger was read through a read-only query of `supabase_migrations.schema_migrations`.
- The snapshot contains 40 ordered entries from 15 November through 27 December 2026.
- Each ledger entry contains exactly one stored SQL statement. The SQL text was copied from `statements[1]` without executing it.
- Each source file is named with the exact production version and migration name.
- `supabase/releases/production-migration-ledger-2026-12-27/manifest.json` records the source version, name, statement count, character count and Git blob SHA-1 for each file.
- The release validator checks the exact file set, ordering, statement count, content hash and credential-like text patterns.

## Why this is required

The prior `main` branch contained files whose names used earlier candidate timestamps and did not contain the complete applied ledger. That mismatch made the checked-in migration directory an unreliable representation of the live production history. This update preserves the production's actual version identifiers and keeps the older 29-entry and staging manifests as dated historical evidence.

## Safety boundary

- No migration was applied to production or staging.
- No table, row, Auth identity, learner record, consent record, provider configuration, secret or production setting was changed.
- No account export, account closure or restore workflow was enabled.
- Production GEA learner-record capture remains disabled.
- The manifest and tests are source provenance only; they are not evidence of a successful fresh database replay.

## Validation

Run `node scripts/test-production-migration-ledger-manifest.mjs` as part of the release workflow. The existing baseline and GEA candidate validators continue to verify the archived 29-entry baseline, the 10 reviewed GEA source modules and the new production migration versions.
