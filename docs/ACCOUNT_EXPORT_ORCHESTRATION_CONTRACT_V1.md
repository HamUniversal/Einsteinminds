# Account-export orchestration contract v1

**Status:** source-only orchestration contract and synthetic tests used by the default-off preview handler.  
**Date:** 2026-12-14.  
**Parent:** account-export core v1.  
**Integration status:** used by the merged Auth-verified preview handler; staging snapshot schema/RPC is installed and `account-export-preview` v1 is deployed to isolated R42 staging with Supabase JWT verification enabled. The handler remains default-off behind an explicit runtime flag and exact staging-project check; no production route is connected.

## Purpose

The reusable account-export core already accepts an authenticated subject and injected source results. This layer defines the next boundary: how a future server handler may obtain a verified Auth identity, fetch owner-scoped source pages, reconcile the current device snapshot, and pass only complete source results to the core.

The module is deliberately adapter-injected. Its tests use in-memory synthetic fixtures only. No Supabase client is created, no network request is made, and no production or staging rows are queried.

## Required adapter contracts

### Auth gateway

The auth gateway method getVerifiedUser() must return a user object only after server-side Supabase Auth getUser() has verified the bearer token presented on the incoming request. A future Edge Function must not derive identity from a request body, query parameter, client-supplied user ID, user-editable metadata, or an unverified local session.

The orchestration layer derives the owner subject exclusively from the verified returned user.id. It rejects a missing/empty subject and does not begin source reads until Auth verification succeeds. It normalizes the device-source classification using a parent-managed signal in app_metadata or user_metadata: parent_managed_child, parent_managed_learner, or age_band=parent_managed selects parent_managed_learner; other values select standard. This metadata classification never grants access, changes owner scope, or overrides user.id. Unknown/future non-parent roles remain eligible for export of their own verified account data and are treated as standard for device-source completeness. User-editable metadata may only select the more restrictive parent-device path.

This gateway is a trust boundary, not a cryptographic verifier implemented by this module. A future handler must implement it correctly and test invalid, expired, missing and cross-user bearer tokens.

### Source gateway

The source gateway method readPage(query) receives a server-derived ownerSubject, an explicit ownerField, a fixed page size, and an opaque cursor. A production adapter must enforce the supplied owner predicate in its database query and retain RLS as defense in depth. Merely receiving an owner filter does not prove that an adapter applied it.

| Source | Normalized owner field | Collection |
|---|---|---|
| profile | userId | records |
| cloud_workspace | userId | records |
| ask_usage | userId | records |
| entitlements | userId | records |
| paypal_subscription_metadata | userId | records |
| institutional_access_request | userId | records |
| provider_directory_submission | ownerId | records |
| resource_contribution_submission | contributorId | submissions |
| resource_contribution_submission | none; parent relationship only | items, audit |

The physical table and column mappings are pinned in docs/ACCOUNT_EXPORT_POSTGRES_SOURCE_MAP_V1.md. Production contribution items and audit rows have no contributor_id; the adapter must constrain them only through submission_id IN (...) using IDs returned by the completed owner-filtered submission read. The orchestration layer rejects rows outside that parent-ID set. It does not send a nonexistent contributor field to the adapter.

### Pagination and fail-closed rules

- Page size is fixed at 250; callers cannot override it.
- At most 1,000 pages may be read per collection.
- A page must contain a records array and a nextCursor that is either a non-empty string or null.
- A collection is complete only when nextCursor is null.
- Repeated cursors, empty pages with a continuation cursor, oversized pages, duplicate identifiable records, malformed pages, adapter errors, foreign-owner rows and out-of-scope contribution rows fail the whole collection.
- A partial collection is discarded. It is not passed to the core as a successful read.
- The execution receipt reports page count, successful item count, whether partial data was discarded, and a non-sensitive error code. It does not disclose raw cursors, database error text or discarded records.

If any one of the three contribution collections fails, the complete contribution source is marked failed and all three partial collections are discarded together.

## Current-device boundary

The device gateway method readCurrentDeviceState({ ownerSubject }) represents a same-device snapshot. The supplied snapshot must repeat the Auth-derived subject exactly. Parent-managed learner state is included whenever the Auth-returned profile carries a recognized parent-managed signal in app_metadata or user_metadata, including the live SPA's user_metadata.account_type=parent_managed_child and age_band=parent_managed values. Such metadata selects only the more restrictive device-local source; the owner remains the verified Auth user.id. If the device snapshot is unavailable or belongs to a different subject, the core keeps the archive incomplete.

The device snapshot is **not cryptographically attested** by this contract. The callable SPA preview helper supplies this handoff using the verified session, the live in-memory workspace for standard accounts, or the exact user-scoped einsteinminds.parent-local.<userId> key for parent-managed accounts. The handler verifies the bearer token again and binds the account subject from Auth. The subject field is a consistency check, not proof that every item in local storage is authentic or complete. Ordinary device preferences remain conditional and do not silently replace signed-in cloud content.

## Execution receipt

buildAccountExportFromGateways() returns:

- archive: the versioned manifest and owner-filtered payload produced by the existing core.
- executionReceipt: adapter-level page/read status, fixed pagination limits, Auth identity-source label, archive status, and the device-attestation limitation.

The execution receipt is a separate diagnostic sidecar, not a digital signature. It documents adapter execution but cannot prove that a future database adapter applied every predicate correctly, that RLS is configured correctly, or that an external processor/log/backup category is complete.

## Synthetic validation

The script scripts/test-account-export-orchestrator-synthetic.mjs exercises the actual orchestration module with reserved .invalid identities and in-memory adapters. It verifies:

- Auth-derived identity overrides malicious user_metadata and caller-supplied account selectors are rejected before reads.
- No source query runs when Auth verification fails.
- Every source page receives the same server-derived owner subject and a fixed page size.
- Multi-page reads complete only at a null cursor.
- Contribution items and audit pages have no direct owner field and are bound only to authenticated-owner submission IDs.
- Foreign-owner rows, repeated cursors, empty continuation pages and mid-stream adapter failures fail closed.
- Partial records are discarded and represented by an incomplete archive status plus a read receipt.
- A partial contribution read cannot produce a partial contribution payload.
- Missing or mismatched parent-managed device state keeps the archive incomplete; standard accounts mark that source not applicable.
- The output still satisfies the existing core's 21-source status and checksum contract.

## Explicit non-actions and remaining gates

The preview handler and callable SPA device handoff are present in the merged architecture branch. The Supabase Edge Function `account-export-preview` was deployed as version 1 to isolated R42 staging on 14 December 2026, with JWT verification enabled. The handler returns 404 unless `ACCOUNT_EXPORT_PREVIEW_ENABLED` is exactly `true` and rejects non-local projects other than the exact R42 staging project reference. This deployment did not set or change that flag or any secret; no visible export button or production route is active. The orchestration module itself still performs no network, database, browser-storage or filesystem I/O. Four schema/RPC migrations are installed only on isolated R42 staging; no production migration or account-row read/write was performed.

Before any live integration, the owner-scoped database mappings, actual Auth verification path, RLS behavior, device snapshot UX, source completeness, user-visible disclosures, unresolved retention/provider/log/backup policies and account-closure decisions must be reviewed and approved. The orchestration contract is not itself approval to access customer records.



## External AI processor boundary — source-traced, not provider-verified

The current tracked Tutor/Ask Agent source is `supabase/functions/agent/index.ts`. Its default chat-completions route uses the Groq-compatible API with `GROQ_API_KEY` (or the existing `LLM_API_KEY` fallback) and a default `LLM_BASE_URL` of `https://api.groq.com/openai/v1`. The server accepts a configured HTTPS `LLM_BASE_URL` override, so a source-only audit cannot assume every production request goes to Groq. The source also includes an optional Cloudflare Workers AI route in `supabase/functions/_shared/einstein-gpu.mjs`; it is eligible only for advanced/structured/worked-solution Tutor requests and only when the explicit server-side enablement, free-plan attestation, credentials, model allowlist and benchmark-approval conditions pass. A failed Cloudflare request falls back to the Groq-compatible route. This is a source-code description of available routing—not confirmation of the exact provider used for any production request.

The Agent constructs provider messages from the system instructions, current learner prompt, bounded recent conversation history and, where present, normalized Tutor state and bounded mastery context. It can also include curated resource/retrieval context and extracted text from a user-attached document (the Agent input is bounded to 28,000 characters). This means the external processor may receive learner-authored prompts and conversation content, lesson/mastery context, resource context and optional document extracts. The administrator-only synthetic GPU benchmark is a separate path: it uses fixed synthetic prompts and is not evidence that ordinary learner traffic uses Cloudflare.

The GPU implementation note dated 9 December 2026 records that Cloudflare credentials were absent and the optional route was disabled at that implementation checkpoint. This export review did not read current production Edge Function secret values or feature-flag values and did not independently establish the actual provider for live requests. No provider-side export, user-scoped request-history retrieval, retention, logging, backup or deletion contract was verified. Accordingly, `external_ai_processors` remains `external_unavailable`; provider-held copies are disclosed as unverified and are not included in the account archive or represented as deleted.

The separate `runtime_logs` source remains `not_verified`: the available log inventory exposed metadata key names only, not log values, and no approved owner-scoped retrieval process was established. `storage_and_backups` also remains `not_verified`: full project backups and off-device copies are not account-owned archives and must not be packaged as if they were user export data. These categories remain excluded from the default archive until the owner scope, retrieval method, retention/deletion behavior and redaction requirements are independently verified.
