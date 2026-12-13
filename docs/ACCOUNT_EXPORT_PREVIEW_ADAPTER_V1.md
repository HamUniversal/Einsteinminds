# Account Export Auth-Verified Preview Adapter v1

**Status:** Source-only preview handler and synthetic tests. Not deployed.  
**Date:** 14 December 2026.  
**Base:** Account-export Postgres source map v1 and orchestration contract v1.

## Purpose

This increment adds an Auth-verified server handler and changes all mapped server sources to one cached call to public.account_export_snapshot_v1(p_user_id). The function is SECURITY INVOKER and STABLE, reads the exact source allowlists with the server-verified Auth UUID, and returns all source arrays from one PostgreSQL command snapshot. The private schema remains unexposed. The handler pages the returned in-memory snapshot without issuing separate database reads. It also accepts an optional, strictly shaped current-device workspace/preferences object from the authenticated browser; request identity and source selection remain server-derived.

The handler is intentionally named and returned as a preview. It is default-off and refuses non-local projects other than the isolated R42 staging project reference. Production project reference fxxjainrhtdezyzbqynn is rejected even when the enable flag is set. It accepts no request-body account ID, table, owner column, or source selector.

## Server-side trust and query rules

1. The handler requires ACCOUNT_EXPORT_PREVIEW_ENABLED=true.
2. SUPABASE_URL must point to the isolated R42 staging project ndbqwonnbxhrcgzhnulb or a local Supabase host. Production is explicitly blocked.
3. The bearer token is verified by calling Supabase Auth getUser(token) with a publishable/anon client. Request-body identity and user-editable metadata are never used.
4. The verified Auth user is classified by the account-type compatibility resolver. Existing parent-managed signals in app_metadata or user_metadata can only select the more restrictive parent-device source path; unknown non-parent account types normalize to standard. User-editable metadata never grants access or changes owner scope.
5. Only after successful Auth and account-type verification does the handler create its server-only service-role client.
6. Every direct-owner source uses the exact physical owner column and a filter equal to verifiedUser.id. The projection checks the owner again after query results return.
7. Contribution items and audit rows are queried only through submission_id IN (IDs returned by the authenticated user's owner-filtered submission query). Their physical rows do not have contributor_id.
8. Query columns are selected from the allowlist. Extra database columns are not forwarded. Reviewer, administrator, and audit-actor identifiers are not selected.
9. The snapshot RPC returns rows in stable primary-key order, with a 5,000-row cap per collection. More than 5,000 rows in any collection causes the whole snapshot call to fail closed. The handler pages returned arrays in 250-row chunks without another database call.
10. The RPC is STABLE and contains only SELECT statements. PostgreSQL executes all reads inside a STABLE function using the calling command's MVCC snapshot, producing one fixed server-data view.
11. No user data is written, no file is persisted, and no subscription or account state is changed.

## Explicitly incomplete sources

- private.ask_usage_daily remains in the unexposed private schema. The single account snapshot RPC reads it as SECURITY INVOKER using the verified user_id. EXECUTE is granted only to service_role; private is not added to Data API exposure.
- The SPA now contains a callable emRequestAccountExportPreview() handoff helper. It requires the client session ID to match the loaded workspace owner. It recognizes the product's existing adult_parent_guardian_educator and parent_managed_child metadata values. The server derives ownership only from verified Auth; user-editable metadata can only move a workspace into the more restrictive parent-device path and never grants access. Standard accounts submit a copy of live in-memory state after syncing the active Ask thread; parent-managed learners refresh and read only einsteinminds.parent-local.<verified-session-user-id>.
- The optional device handoff accepts only workspaceState, an allowlisted preferences object and an optional short revision. The server binds ownerSubject from verified Auth; client-supplied identity or extra source selectors are rejected. The client removes account-control fields and provider keys before transmission, and the server repeats the checks and sanitization.
- A browser-supplied snapshot is not cryptographically attested. The handler removes redundant account identity/control fields and the archive sanitizer removes known credential fields, but arbitrary user-authored content is not independently verified. Cloud and device versions are preserved separately without last-write-wins.
- scripts/test-account-export-device-handoff.mjs validates standard in-memory capture, the exact parent-local key, owner/account-type mismatch rejection, local-state preference boundaries, and that snapshot preparation does not mutate live workspace settings. The SPA helper is callable but deliberately has no visible button or automatic invocation; the preview feature remains default-off. Hosted R42 staging lacks five mapped public source tables and the two catalogue parent tables referenced by contribution items. A source-only migration now defines all seven missing tables from production catalog metadata, including full resource/category columns, generated search vector, constraints, indexes, RLS policies, grants and foreign-key actions. CI applies that migration only to its disposable local Supabase stack and validates the full parity contract.
- The preview remains incomplete even when a device snapshot is supplied. Provider-held copies, retention/backup policies, privacy approvals and lifecycle gates remain unresolved; the staging catalog also lacks five of the nine mapped public source tables.
- Each collection is capped at 5,000 records. Exceeding the cap fails the entire snapshot rather than silently truncating an export.
- Runtime logs, storage/backups, provider-held copies, learning-record sources not present in production, and external AI processor copies remain disclosed exclusions or unverified categories.
- The handler is not a user-facing export product. It has no SPA button, download persistence, email delivery, background job, or expiry workflow.

## Validation

scripts/test-account-export-preview-adapter.mjs uses synthetic reserved .invalid identities and a fake snapshot RPC. It verifies default-off behavior, production-project blocking, invalid body/token handling, exactly one snapshot call per export, owner identity binding, foreign-user exclusion, parent-submission filtering, reviewer/admin redaction, rejection of forged device owner fields, bounded device snapshot input, device identity/secret redaction and always-incomplete receipts with and without the optional handoff. The isolated PostgreSQL workflow validates the actual snapshot SQL, STABLE volatility, owner isolation, private-schema access, row caps and overflow behavior. The generated local source-parity migration and its catalog test validate the seven missing source/dependency schemas, generated resource search vector, indexes, foreign-key actions, RLS policies and grants.

The Edge Function entrypoint, server snapshot SQL and browser handoff helper are validated in CI against a disposable local Supabase stack and synthetic browser state. The snapshot guarantee follows PostgreSQL's documented STABLE-function MVCC behavior; no staging or production migration or deployment is performed.

## Release boundary

This is source-only and must remain unmerged/un-deployed until the remaining account-export scope and product/privacy approvals are completed. It does not create a public UI, change production or staging secrets, run migrations, expose schemas, query live account rows, alter account data, or enable full account export. The preview returns an incomplete archive whenever sources cannot be verified; it never describes an incomplete archive as complete.
