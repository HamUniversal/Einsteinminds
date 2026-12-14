# Account Export Auth-Verified Preview Adapter v1

**Status:** Preview handler and synthetic tests are merged into the architecture branch; staging schema/RPC prerequisites are applied and catalog-verified. The Edge Function is deployed to isolated R42 staging as v1 with Supabase JWT verification, but remains default-off and has no learner-facing UI.  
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
   The internal free-form `user_entitlements.note` field is also excluded; the export includes only plan, billing-cycle, status, effective dates, source category and update time.
9. The snapshot RPC returns rows in stable primary-key order, with a 5,000-row cap per collection. More than 5,000 rows in any collection causes the whole snapshot call to fail closed. The handler pages returned arrays in 250-row chunks without another database call.
10. The RPC is STABLE and contains only SELECT statements. PostgreSQL executes all reads inside a STABLE function using the calling command's MVCC snapshot, producing one fixed server-data view.
11. No user data is written, no file is persisted, and no subscription or account state is changed.

## Explicitly incomplete sources

- private.ask_usage_daily remains in the unexposed private schema. The single account snapshot RPC reads it as SECURITY INVOKER using the verified user_id. EXECUTE is granted only to service_role; private is not added to Data API exposure.
- The SPA now contains a callable emRequestAccountExportPreview() handoff helper. It requires the client session ID to match the loaded workspace owner. It recognizes the product's existing adult_parent_guardian_educator and parent_managed_child metadata values. The server derives ownership only from verified Auth; user-editable metadata can only move a workspace into the more restrictive parent-device path and never grants access. Standard accounts submit a copy of live in-memory state after syncing the active Ask thread; parent-managed learners refresh and read only einsteinminds.parent-local.<verified-session-user-id>.
- The optional device handoff accepts only workspaceState, an allowlisted preferences object and an optional short revision. The server binds ownerSubject from verified Auth; client-supplied identity or extra source selectors are rejected. The client removes account-control fields and provider keys before transmission, and the server repeats the checks and sanitization.
- A browser-supplied snapshot is not cryptographically attested. The handler removes redundant account identity/control fields and the archive sanitizer removes known credential fields, but arbitrary user-authored content is not independently verified. Cloud and device versions are preserved separately without last-write-wins.
- scripts/test-account-export-device-handoff.mjs validates standard in-memory capture, the exact parent-local key, owner/account-type mismatch rejection, local-state preference boundaries, and that snapshot preparation does not mutate live workspace settings. The SPA helper is callable but deliberately has no visible button or automatic invocation; the preview feature remains default-off. The seven previously missing staging relations are now provisioned from production-derived schema metadata. The source-parity, private Ask-usage access, and snapshot migrations were applied only to isolated R42 staging; catalog verification confirms RLS on all seven tables, expected grants/policies, dependency foreign keys and service-role-only RPC access. No production migration or account-row read was performed.
- The preview remains incomplete even when a device snapshot is supplied. Provider-held copies, retention/backup policies, privacy approvals and lifecycle gates remain unresolved; no third-party provider, operational log, backup or external AI processor copy has been verified.
- Each collection is capped at 5,000 records. Exceeding the cap fails the entire snapshot rather than silently truncating an export.
- Runtime logs, storage/backups, provider-held copies, learning-record sources not present in production, and external AI processor copies remain disclosed exclusions or unverified categories.
- The handler is not a user-facing export product. It has no SPA button, download persistence, email delivery, background job, or expiry workflow.

## Validation

scripts/test-account-export-preview-adapter.mjs uses synthetic reserved .invalid identities and a fake snapshot RPC. It verifies default-off behavior, production-project blocking, invalid body/token handling, exactly one snapshot call per export, owner identity binding, foreign-user exclusion, parent-submission filtering, reviewer/admin redaction, rejection of forged device owner fields, bounded device snapshot input, device identity/secret redaction and always-incomplete receipts with and without the optional handoff. The isolated PostgreSQL workflow validates the actual snapshot SQL, STABLE volatility, owner isolation, private-schema access, row caps and overflow behavior. The generated local source-parity migration and its catalog test validate the seven missing source/dependency schemas, generated resource search vector, indexes, foreign-key actions, RLS policies and grants.

The Edge Function entrypoint, server snapshot SQL and browser handoff helper are validated in CI against a disposable local Supabase stack and synthetic browser state. The snapshot guarantee follows PostgreSQL's documented STABLE-function MVCC behavior. The three staging-only schema/RPC migrations were subsequently applied and catalog-verified. A fourth staging-only migration, `20261213200044 r42_account_export_snapshot_v1_exclude_internal_entitlement_note`, replaces the snapshot function's entitlement projection to omit the internal free-form note. A rollback-only synthetic owner test confirms the user's entitlement plan/status remain present while the note field/value are absent. The Edge Function remains undeployed and no production migration was run.

A separate rollback-only integration test was then run against the hosted isolated R42 staging project. It inserted two synthetic Auth owners and synthetic rows in every mapped server collection, invoked the actual `account_export_snapshot_v1` RPC as `service_role`, and verified owner-only results for all direct-owner collections, cross-owner workspace exclusion, contribution submission/item/audit scoping through the first owner's submission IDs, a consistent-snapshot receipt, and omission of audit actor and free-form note fields. All assertions passed. A second transaction verified the separate `account_export_ask_usage_page_v1` RPC's owner filter and offset paging. Both transactions were rolled back; follow-up reads confirmed the synthetic Auth, Ask-usage, catalogue, contribution and billing fixtures were absent. No real learner/customer rows were read or changed.

## Release boundary

This remains a draft and must stay unmerged/un-deployed until the remaining account-export scope and product/privacy approvals are completed. It has no public UI, no staging feature flag or secrets were changed, and no schema was exposed through the Data API. The four schema/RPC migrations are installed only on isolated R42 staging; production is unchanged and no real learner/customer rows were queried. The preview returns an incomplete archive whenever sources cannot be verified; it never describes an incomplete archive as complete.

## Blocking workspace nested-field schema gate — 14 December 2026

The server-side PostgreSQL collections use explicit column projections, but the application workspace is a separate JSON document. The current SPA handoff clones the standard signed-in in-memory state (or the exact parent-local state), removes selected account-control fields and the provider key, and sends the remaining workspace object. The core recursively removes known credential and third-party identity key names. That recursive denylist is **not** a versioned nested-field allowlist: an unfamiliar future property can pass through.

The default application state contains both fixed fields and open-ended data structures, including saved items, Ask threads, focus sessions, assessment maps, queue/audit collections, arcade and wellbeing state, referral ledger entries, connection/chat maps, space groups, and spelling dictionaries. Defaults do not define every nested record shape or every key added by later product features. An allowlist derived only from `DEFAULT_STATE` could silently omit legitimate learner-created content; a denylist alone cannot prove that unfamiliar nested content is safe.

The core now marks `cloud_workspace` as `unverified` whenever it receives a workspace object that has not passed a versioned nested-field validator. A present parent-managed device snapshot and a present standard current-device workspace/preferences snapshot are also marked `unverified`. Therefore, even when all database reads and owner checks succeed, the core cannot generate a `complete` manifest. The handler retains its independent always-incomplete preview boundary.

This is a deliberate fail-closed status gate, not a completed schema solution. Before any archive may be considered complete, a separate schema increment must:

1. Inventory the actual persisted and exported fields from the SPA state writers/readers, including dynamic record maps and nested arrays.
2. Define versioned allowlists for each supported workspace section and each nested record type.
3. Preserve documented learner-authored content while rejecting or marking unknown fields unverified; do not silently drop unknown content.
4. Add adversarial fixtures for future/unknown keys, credential-shaped keys, third-party identity fields, malformed nested records, and round-trip preservation of known learner data.
5. Validate cloud workspace, standard current-device state, parent-managed device state, and preference substructures independently.

Until that work is complete, the account-export preview remains incomplete, default-off, and undeployed. No schema/feature-flag/secret or production change is authorized by this draft.

## Parent-managed device refresh must succeed before handoff — 14 December 2026

The current-device helper refreshes the exact parent-local key from the live in-memory workspace before reading it for the preview request. The persistence helper now returns an explicit success boolean. A serialization or localStorage write/quota error returns `false`; the export handoff fails closed and does not read the existing key. This prevents a prior snapshot from being mislabeled as the current device state when refresh fails. Ordinary account handoff continues to snapshot the current in-memory workspace and does not require a parent-local write.

The device-handoff test now executes the production `emStoreParentLocalState` helper in its VM harness. It covers successful refresh, no parent-local write for ordinary accounts, and a pre-existing stale key with simulated localStorage write failure. The stale-key case asserts that the current preview function rejects and makes zero Edge Function invocations. This addresses stale-device-snapshot substitution only; it does not cryptographically attest the browser, prove all device-local content is represented, or prove that every unsaved source was captured.


## Synchronize active Ask thread for both account types — 14 December 2026

The current-device snapshot helper now invokes the synchronous Ask-thread reconciliation before branching between ordinary and parent-managed device storage. This makes the live `state.chat` messages and tutor snapshot available to the normal thread record before either account type snapshots the current device. The regression fixture uses an active parent-managed thread whose saved messages are stale, then verifies that the handoff contains the latest in-memory message. Ordinary-account behavior is unchanged: it still captures the live in-memory workspace without writing a parent-local key.

This improves capture of the active thread only. It does not prove complete coverage of all device-local or unsaved sources, and it does not alter the unverified device-provenance classification.
