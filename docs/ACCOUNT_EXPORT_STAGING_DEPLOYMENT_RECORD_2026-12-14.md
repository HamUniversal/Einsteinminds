# Account export preview — staging deployment record

**Date:** 14 December 2026  
**Status:** Deployed to isolated R42 staging; default-off; not a production release.

## Source and merge

- Repository: `HamUniversal/Einsteinminds`
- PR #122: https://github.com/HamUniversal/Einsteinminds/pull/122
- Target branch: `architecture/account-export-postgres-source-map-20261214`
- Merge commit: `9cc3afe8ca1d605dcb4a9e4e4fa451236c287d0b`
- Post-merge release validation run: `49239174845` — completed successfully.

## Staging deployment

- Project: `Einsteinminds-R42-Staging`
- Project reference: `ndbqwonnbxhrcgzhnulb`
- Function: `account-export-preview`
- Deployed version: `1`
- Function status: `ACTIVE`
- Supabase JWT verification: enabled (`verify_jwt=true`)
- Deployed bundle SHA-256: `5194018cfd727fc59151884fe4bd6f6a5a5056a28014a0f5f81eba8cd867b25e`
- Bundle includes the entrypoint, Auth-verified preview handler, orchestration core, Postgres source map and versioned workspace schema.

## Runtime and access boundaries

The handler has two independent code-level gates:

1. `ACCOUNT_EXPORT_PREVIEW_ENABLED` must equal `true`; otherwise the handler returns 404.
2. The Supabase URL must resolve to the exact R42 staging project reference (or a permitted local Supabase host). A production project reference is rejected.

Deployment did not set or change the preview flag or any secret. No learner-facing export button, download, email delivery or automatic invocation is connected. The preview response explicitly reports `deployable: false` and archive status `incomplete`; no data is written or deleted.

## Post-deployment checks

- The project was confirmed `ACTIVE_HEALTHY`.
- The function was confirmed `ACTIVE`, version 1, with `verify_jwt=true`.
- The production Supabase project was separately checked and does not contain an `account-export-preview` function.
- A read-only 24-hour function-log query returned no matching entries for this function. No runtime preview invocation was established by that query.
- Health advisors returned no findings.
- Security advisors returned 19 informational RLS-enabled/no-policy findings. A metadata-only grant check confirmed that `anon` and `authenticated` have no SELECT on all 19 checked tables; the private schema is not USAGE-accessible to either role. The findings were not “fixed” by weakening RLS or granting browser access.
- Additional performance informational findings were left unchanged; no indexes or constraints were altered.

## Explicit non-actions

No production application deployment, production Supabase deployment, production migration, learner/customer record query, account export, account deletion, secret/flag activation, or feature-UI change occurred.

## Remaining release gates

- Complete and independently verify source coverage, unsaved/device provenance and nested workspace schema contracts.
- Complete adversarial and end-to-end tests for the deployed handler using synthetic staging identities; the feature gate remains off until a controlled test window is approved.
- Resolve privacy, retention, account-closure and lifecycle approvals without inventing retention periods or processor capabilities.
- Verify external AI processor routing/retention, owner-scoped logs, and backups/off-device copies.
- Do not promote to `main`, enable the preview, or claim a complete archive until every applicable gate is satisfied.
