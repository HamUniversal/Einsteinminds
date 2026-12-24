# Production migration ledger recovery — 24 December 2026

## Result

The production Supabase migration ledger contains 29 applied migrations. The repository previously tracked only 14 SQL files, and those 14 files used filename timestamps that did not match the production ledger versions.

This recovery restores all 29 canonical SQL files under `supabase/migrations/` using the exact SQL text stored in the live production ledger's `supabase_migrations.schema_migrations.statements[1]` field.

- 15 earlier production migrations were absent from the tracked migration directory and have been recovered from the production ledger.
- The other 14 curriculum migration statements were already represented in Git and matched the production statement text; their filenames are now aligned to the actual production version identifiers.
- Every recovered file has a Git blob SHA, source statement character count, and ledger version in `supabase/releases/production-migration-ledger-2026-12-24/manifest.json`.
- A CI test checks the exact 29-file set, filename/version mapping, statement lengths and Git blob SHA-1 values.

## Safety boundary

This change is a **source-history recovery only**. It does not execute SQL, apply migrations, alter production or staging data, deploy Edge Functions, or enable GEA features.

All 29 versions already exist in the live production migration ledger. The recovered files must therefore be treated as the historical source of already-applied changes, not as a new migration batch to execute manually.

Before any future schema change, validate the complete migration chain against a disposable Supabase/PostgreSQL environment. New schema changes must use a new version later than the current production head (`20261222115255`).

## Important distinction

The staging project has a separate 54-entry ledger. Staging-only migrations, temporary support objects, and R42 preview extensions are intentionally not copied into this 29-entry production baseline.

## Pre-ledger CI bootstrap

A clean Supabase replay initially failed because the first tracked production migration grants privileges on `public.profiles`, a table that predates the 29-entry migration ledger. The live production catalog confirms this table has columns `id`, `display_name`, and `created_at`; an Auth foreign key; a display-name length constraint; and four owner-scoped policies.

The fixture at `ci-bootstrap/preledger_profiles.sql` recreates only that empty schema and those policies in the disposable CI stack, before the first recorded migration. It does not copy production profile rows, does not enter the 29-file migration directory in Git, and is never applied to production. The manifest test checks the fixture's key safety requirements.
