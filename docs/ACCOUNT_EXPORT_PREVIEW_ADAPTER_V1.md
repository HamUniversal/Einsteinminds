# Account Export Auth-Verified Preview Adapter v1

**Status:** Source-only preview handler and synthetic tests. Not deployed.  
**Date:** 14 December 2026.  
**Base:** Account-export Postgres source map v1 and orchestration contract v1.

## Purpose

This increment adds the first server-handler boundary around the existing account-export core and production-schema source map. It verifies the bearer token with Supabase Auth server-side, derives account identity only from the verified Auth user, and reads only the explicit source allowlist through owner filters. Public sources use the mapped Postgres columns; the private Ask-usage source uses one narrowly scoped public RPC callable only by service_role.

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

- private.ask_usage_daily remains in the unexposed private schema. The adapter calls only public.account_export_ask_usage_page_v1, a SECURITY INVOKER table-returning function with a fixed source, a mandatory user_id filter, bounded pagination (maximum 250 rows), and EXECUTE granted only to service_role. The private schema is not added to Data API exposure. The migration ensures service_role has private-schema USAGE and SELECT on the Ask-usage table, and grants function EXECUTE only to service_role. The current staging catalog confirms anon and authenticated have neither private-schema USAGE nor direct table SELECT; their access remains denied. Existing service_role table grants are preserved. The Edge Function passes only the identity returned by server-side Auth verification.
- Parent-managed learner state is browser-local. This handler does not accept or fabricate a device snapshot. It leaves the parent-managed-device source pending.
- Independent PostgREST and RPC page requests do not share a transactionally consistent database snapshot. This preview therefore forces manifest.status to incomplete and records snapshotConsistency=not_established_independent_database_reads, even when all currently queried server sources return successfully.
- Runtime logs, storage/backups, provider-held copies, learning-record sources not present in production, and external AI processor copies remain disclosed exclusions or unverified categories in the existing core.
- The handler is not a user-facing export product. It has no SPA button, download persistence, email delivery, background job, or expiry workflow.

## Validation

scripts/test-account-export-preview-adapter.mjs uses synthetic reserved .invalid identities, a fake Supabase query builder and a fake RPC. It verifies default-off behavior, production-project blocking, invalid body/token handling, exact owner filters on every public source, verified-owner arguments to the Ask-usage RPC, foreign-user exclusion, parent-submission filtering for contribution children, reviewer/admin redaction, and an always-incomplete preview receipt until snapshot/device reconciliation is implemented. The isolated PostgreSQL workflow separately tests the real function ACLs, SECURITY INVOKER behavior, private-schema grants, owner isolation, bounds and pagination.

The Edge Function entrypoint is type-checked in CI. The SQL function and its grants are applied only to a disposable local Supabase stack and verified with synthetic rows. This validates the SQL and synthetic data flows; it does not set staging or production secrets, deploy the function, or establish production readiness.

## Release boundary

This is source-only and must remain unmerged/un-deployed until the remaining account-export scope and product/privacy approvals are completed. It does not create a public UI, change production or staging secrets, run migrations, expose schemas, query live account rows, alter account data, or enable full account export. The preview returns an incomplete archive whenever sources cannot be verified; it never describes an incomplete archive as complete.
