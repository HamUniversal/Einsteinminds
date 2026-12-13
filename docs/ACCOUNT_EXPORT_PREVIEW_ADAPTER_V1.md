# Account Export Auth-Verified Preview Adapter v1

**Status:** Source-only preview handler and synthetic tests. Not deployed.  
**Date:** 14 December 2026.  
**Base:** Account-export Postgres source map v1 and orchestration contract v1.

## Purpose

This increment adds the first server-handler boundary around the existing account-export core and production-schema source map. It verifies the bearer token with Supabase Auth server-side, derives account identity only from the verified Auth user, and reads only the explicit public-table allowlist through the owner filters in the Postgres source map.

The handler is intentionally named and returned as a preview. It is default-off and refuses non-local projects other than the isolated R42 staging project reference. Production project reference fxxjainrhtdezyzbqynn is rejected even when the enable flag is set. It accepts no request-body account ID, table, owner column, or source selector.

## Server-side trust and query rules

1. The handler requires ACCOUNT_EXPORT_PREVIEW_ENABLED=true.
2. SUPABASE_URL must point to the isolated R42 staging project ndbqwonnbxhrcgzhnulb or a local Supabase host. Production is explicitly blocked.
3. The bearer token is verified by calling Supabase Auth getUser(token) with a publishable/anon client. Request-body identity and user-editable metadata are never used.
4. The server-controlled app_metadata.account_type must be standard or parent_managed_learner. Unknown types are rejected before a privileged client is created.
5. Only after successful Auth and account-type verification does the handler create its server-only service-role client.
6. Every direct-owner source uses the exact physical owner column and a filter equal to verifiedUser.id. The projection checks the owner again after query results return.
7. Contribution items and audit rows are queried only through submission_id IN (IDs returned by the authenticated user's owner-filtered submission query). Their physical rows do not have contributor_id.
8. Query columns are selected from the allowlist. Extra database columns are not forwarded. Reviewer, administrator, and audit-actor identifiers are not selected.
9. Pagination uses stable primary-key ordering and fixed 250-row ranges. Cursor input is generated internally by the orchestration layer and validated by the adapter.
10. No user data is written, no file is persisted, and no subscription or account state is changed.

## Explicitly incomplete sources

- private.ask_usage_daily is not reachable through the default Data API schema exposure. The handler deliberately fails this source with private_source_requires_approved_rpc. Do not expose the private schema simply to support export. A narrowly scoped service-only RPC or a separately approved direct-database reader is required.
- Parent-managed learner state is browser-local. This handler does not accept or fabricate a device snapshot. It leaves the parent-managed-device source pending, which keeps that archive incomplete.
- Runtime logs, storage/backups, provider-held copies, learning-record sources not present in production, and external AI processor copies remain disclosed exclusions or unverified categories in the existing core.
- The handler is not a user-facing export product. It has no SPA button, download persistence, email delivery, background job, or expiry workflow.

## Validation

scripts/test-account-export-preview-adapter.mjs uses synthetic reserved .invalid identities and a fake Supabase query builder. It verifies default-off behavior, production-project blocking, invalid body/token handling, exact owner filters on every public source, parent-submission filtering for contribution children, exclusion of reviewer/admin fields, private-schema fail-closed behavior, and parent-managed device incompleteness.

The Edge Function entrypoint is type-checked in CI. This validates code and synthetic data flows only. It does not establish staging Data API grants, project secrets, live Auth behavior, or production readiness.

## Release boundary

This is source-only and must remain unmerged/un-deployed until the remaining account-export scope and product/privacy approvals are completed. It does not create a public UI, change production or staging secrets, run migrations, expose schemas, query live account rows, alter account data, or enable full account export. The preview returns an incomplete archive whenever sources cannot be verified; it never describes an incomplete archive as complete.
