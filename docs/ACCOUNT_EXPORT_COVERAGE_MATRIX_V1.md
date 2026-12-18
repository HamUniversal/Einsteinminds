# Einstein Minds Account Export Coverage Matrix v1

**Status:** Incomplete engineering inventory. No account-wide export implementation is included.
**Evidence matrix observed:** 14 December 2026; **owner release hold reaffirmed:** 16 December 2026
**Evidence baseline:** `docs/ACCOUNT_CLOSURE_IMPACT_REGISTER_V1.md` and `docs/ACCOUNT_CLOSURE_LIFECYCLE_DECISIONS_V1.md`
**Machine-readable matrix:** `governance/account-export-coverage-v1.json`
**Schema:** `schemas/account-export-coverage-v1.schema.json`

## 1. Verdict

**A complete account-wide export is not currently available.** The production SPA contains seven feature-scoped download paths, but no consolidated account archive, category manifest, checksum receipt or completion report. The deployed `platform-api` v24 returns the authenticated workspace and supports profile, billing, provider-submission and contribution operations, but its inspected action set has no account-export action. Its deployed source is not tracked in the repository.

The matrix is based on source code, deployed Edge Function source, and production/staging database catalog metadata. No customer workspace, note, transcript, profile, Auth row, log message or other learner content was retrieved for this work.

## 1.1 Implementation progress — 14 December 2026

PR #122's Auth-verified account-export preview handler and Postgres snapshot adapter are merged into the architecture source stack and deployed to isolated R42 staging as version 2 with Supabase JWT verification enabled. The staging preview handler requires the server-side `ACCOUNT_EXPORT_PREVIEW_ENABLED=true` flag; the connected project's runtime flag value was not inspected. It rejects non-staging project references, always reports an incomplete, non-deployable archive, and no learner-facing export control or downloadable archive was found. Production has no account-export route.

The isolated R42 staging project received three schema/RPC migrations on 14 December 2026:

- `20261213191622 r42_account_export_staging_source_parity`
- `20261213191623 r42_account_export_private_ask_usage_rpc`
- `20261213191625 r42_account_export_snapshot_v1`

The seven previously absent relations were created empty from production-derived definitions. The staging catalog now contains 26 application tables, all 26 with RLS enabled. The private schema remains unexposed; both export RPCs use `SECURITY INVOKER`, an empty search path and `service_role`-only EXECUTE grants. Production schema and data were not changed.

A rollback-only hosted staging test used two synthetic owners and validated all ten mapped collections, owner isolation, contribution-child scoping, third-party audit redaction and the stable snapshot receipt. The transaction was rolled back and follow-up checks confirmed the synthetic Auth, catalogue, contribution and billing rows were absent. No learner/customer rows were retrieved or modified.

These changes advance the staging implementation but do not change the matrix verdict: the preview is deployed only to staging and remains inaccessible to learners behind its default-off runtime flag; the archive is always marked incomplete; parent-managed device provenance is not independently attested; and external processors, operational logs and backups remain unverified.

## 2. Existing feature-scoped downloads

| Export surface | Current format | What it actually covers | What it does not cover |
|---|---|---|---|
| Ask → selected conversation | JSON | One owner-selected thread: sanitized messages, tutor snapshot, title and timestamps. | All other threads in the workspace; the rest of the account. |
| Portfolio → Journal → selected note | TXT, Markdown or HTML | One selected note at a time. | All notes/folders in one archive, journal migration state, other workspace data. |
| Portfolio → Saved | CSV | Saved resource rows with name, URL, description, access and level. | Goals, learning progress, visit history and other saved-state metadata. |
| Portfolio → Analytics | CSV | Aggregate metrics: visits, saved count, goals, game levels, completed assessment banks, referral earnings, prompt count and domain counts. | Raw visit history, individual activity events, assessment answers, game detail, wellbeing entries or a full activity ledger. |
| Portfolio → CV | JSON | The current structured CV document. | The separate saved CV text documents in the `cvs` collection and other portfolio data. |
| CV editor | TXT | One selected CV text document. | The full CV collection or complete portfolio. |
| Booking calendar action | ICS | One selected booking/session event per file. | All bookings and the rest of the account. |

The seven downloads are useful feature-level tools, not an account archive. Importing a transcript as a new conversation is not an export mechanism.

## 3. Where account data actually lives

### Authenticated cloud workspace

The root SPA stores most learner and application state in `public.user_workspaces.state` as one JSONB workspace document. The authenticated `platform-api` summary action returns that state to the signed-in client. The client builds the cloud payload from the current in-memory state and clears or sanitizes selected fields before sync:

- clears legacy `chat`, top-level `tutor` active state and `accounts`;
- clears `provider.key`;
- removes `user.email`, `user.userId` and `user.isAdmin` from the workspace copy;
- keeps the other workspace fields unless a special account-type rule applies.

The workspace can contain Ask threads, profile and portfolio content, notes, goals, learning tracker entries, CVs, saved resources, visit history, focus/assessment/game state, wellbeing state, referral/mastery data, bookings, notifications and other app state. Some of those fields have no feature-specific export.

For parent-managed learner access, the cloud payload is intentionally reduced to device preferences, onboarding state, domains and last domain. The full learner workspace is stored separately in browser localStorage under a user-specific parent-local key and is not retrievable from the server-side workspace row.

### Device and session storage

The ordinary browser store `einsteinminds.pure.v1` is deliberately rewritten without most signed-in user content; it retains device preferences and guest-saved state. Supabase Auth may use localStorage or sessionStorage for its authenticated session. Those credentials are never part of an account export.

Parent-managed local state is different: `einsteinminds.parent-local.<userId>` stores a device-local copy of the learner state. A server-side export cannot include this content unless the current signed-in device explicitly contributes it. A receipt must say when that device copy was not available.

### Important sync-integrity blocker

The SPA rejects a cloud workspace payload when its serialized JSON string exceeds **430,000 JavaScript string-length units**. The deployed `platform-api` independently rejects workspace state over **450,000 JavaScript string-length units**. The note editor's size warning is much higher (3.4 MiB). The standard signed-in `save()` path deliberately strips user content from the ordinary browser store; parent-managed accounts use a separate device copy.

This creates an export-integrity risk: a last cloud snapshot is not proof that it contains the latest in-memory state, particularly after a failed or oversized sync. The app's error message says changes remain on the device, but the normal local save path does not retain a complete signed-in workspace copy. Export must detect cloud/device divergence and must not issue a complete receipt from the cloud row alone.

## 4. Source coverage matrix

| Data category | Verified source(s) | Current coverage | Required account-export treatment |
|---|---|---|---|
| Auth identity and profile | Supabase Auth `auth.users` and managed identity records; `public.profiles` | Partial. The client sees the signed-in email and limited metadata; `platform-api` summary returns display name/email verification. No account archive exists. | Include the account's own identity/profile attributes and linked identity-provider names where permitted. Never export password hashes, access/refresh tokens, session secrets, MFA seeds, recovery codes, OAuth tokens or private WebAuthn material. |
| Main workspace | `public.user_workspaces.state` | Workspace can be read by the authenticated client, but there is no packaged account export or versioned export manifest. | Export a versioned, explicit allowlist of the signed-in user's workspace fields. Preserve nested IDs/timestamps; redact secrets and third-party data. |
| Parent-managed workspace | Browser localStorage `einsteinminds.parent-local.<userId>` | Device-only. The server receives only a preference/domain whitelist for this account type. | Require an on-device export step. Mark the archive incomplete when that device is unavailable; never imply the server copy is complete. |
| Unscoped saved-resource state | Browser localStorage `einsteinminds.saved-resource-cache.v1` (main-app resource metadata cache) and `einsteinminds.resource-directory.saved.v1` (Classic directory saved UUIDs) | Not verified / unattributable. Both are browser-wide keys without verified authenticated-account ownership and may contain guest or other-account activity. The main-app metadata cache is bounded to 400 entries. | Exclude both keys from an account archive and disclose them as unverified/unattributable until per-user storage and shared-device isolation are implemented and tested. |
| Daily Ask usage | `private.ask_usage_daily` | Partial. Summary reads the current local date's quota count; no export/history action was found. | Include all dates for the authenticated user, subject to the approved purpose and retention policy. |
| Entitlements | `public.user_entitlements` | Partial. Server computes current plan/billing entitlement; no export of the entitlement history/source/note rows was found. | Include the user's own plan, billing cycle, effective dates, status and source fields; do not expose other users' creator identifiers. |
| Subscription metadata | `public.paypal_subscriptions`; deployed `paypal-subscriptions` v30 and `paypal-webhook` v27 | Partial. The signed-in status action returns a limited current-subscription summary. No full provider transaction/export is available through Einstein Minds. | Include local subscription reference, plan, state, payer email, billing timestamps and cancellation state. Treat provider-held payment instruments, invoices and wider transaction history as external-provider data. |
| Institutional access request | `public.institutional_access_requests` | No export found. The SPA inserts the user's own request, but no read/export UI or account-export route was found. | Include the user's own request fields, message, consent-to-contact value and status. |
| Provider application | `public.provider_directory_submissions` | Partial. `provider_mine` returns a limited list and omits some submitted fields such as biography, languages, subjects and learning stages. | Include the account's own complete submission and its review status/notes; exclude other applicants' records. |
| Resource contributions | `public.resource_contribution_submissions`, `public.resource_contribution_items`, `public.resource_contribution_audit` | Partial. `contribution_mine` returns submission metadata but omits the submitted `records` payload; no contributor-scoped audit export action was found. | Include the user's original submitted records and their own submission/review events. Redact other users' identities and unrelated catalogue data. |
| Tenant roles and learner relationships | Staging-only `private.learning_principal_refs`, `tenant_role_grants`, `learner_relationships`, `tenant_authority_events`, `tenant_authority_operators`, `tenant_registry`, `tenant_hierarchy_links` | Not in production catalog at observation. No root account-export surface was found. | When these tables are deployed, include only the user's own principal, grants and relevant relationship/authority events. Redact other learners' identities and shared tenant data. |
| Learning evidence, assessment, consent and eligibility | Staging-only `public.learning_evidence_events`, `learning_assessment_sessions`, `learning_record_consent_events`, `learning_record_eligibility_events` | Not in production catalog at observation; R42 client flag is explicitly false. No current production export. | When deployed and enabled, include the learner's own evidence, assessment-session metadata, consent history and eligibility history. Preserve event sequence/provenance; do not include another user's reviewer content. |
| Age-assurance records | Staging-only `public.kid_age_assurance_sessions`, `kid_age_assurance_events`, `kid_age_assurance_revocations` | Not in production catalog at observation. No export path found in the root SPA or current platform API. | Treat as a separately governed sensitive category. Include only the user's own records and only the minimum verification metadata approved for portability; resolve revocations through a verified session link. |
| Shared resource catalogue | `public.resources`, `resource_categories`, `resource_category_links`, `resource_sources`, `resource_verification_evidence` | Shared catalogue, not account-owned personal data. | Do not export the whole catalogue as user data. The Saved CSV already contains a user's saved resource references; include only the user's own contribution/submission links separately. |
| Resource outbound events | `public.resource_outbound_events` | The table has no user/Auth foreign key; events cannot reliably be attributed to a particular account. The browser workspace separately holds a limited user visit history. | Do not claim these global events as part of an individual's export. Include the account's own workspace history instead. |
| PayPal webhook ledger | `public.paypal_webhook_events` | Shared operational ledger with no user/Auth foreign key. | Do not export the global event ledger. Include only the account's linked subscription state and approved provider-sourced records. |
| Runtime logs and telemetry | Supabase unified log streams and any external sinks | No account export route or verified per-user log mapping. Field names can contain identifiers, request metadata, URLs and search parameters; actual log values were not inspected here. | Keep out of the default archive. Maintain a separate approved access/disclosure process and never expose other users' or system-wide logs. |
| AI and external processor copies | Production Edge Functions `agent` v86 and `agent-tutor-preview` v74 (both ACTIVE, JWT verified); Groq-compatible `LLM_BASE_URL` route; optional Cloudflare Workers AI adapter | Both deployed functions were read-only inspected; their bundle hashes match and the Agent bundle matches tracked source. The request path may send bounded prompts/history, Tutor context and up to 28,000 characters of extracted document context. The deployed production bundles still accept any HTTPS `LLM_BASE_URL` host, but the unreleased architecture candidate now enforces HTTPS `api.groq.com/openai/v1`, rejects URL credentials/non-default ports/query/fragment, and blocks redirects. The new guard is not production-deployed and the actual configured host remains unverified. Current endpoint/secrets/flags, account-level Groq ZDR setting, Cloudflare agreement acceptance and runtime log sinks remain unverified. Public Groq docs describe default no-retention for normal inference but up to 30-day reliability/abuse logging unless ZDR applies; Cloudflare Workers AI documents no retention after stateless inference delivery and no model training, subject to stated exceptions. An unreleased architecture candidate now adds a strict Groq endpoint allowlist; this is not yet active in production. | Keep external processor data unavailable in the archive. Verify the actual live endpoint, deploy the candidate host allowlist only if the configured provider matches it, and verify new deployed bundle hashes; confirm actual provider configuration, ZDR, contract/DPA applicability, stateful logging/storage settings and external log sinks before claiming complete processing or deletion coverage.
| Storage objects and backups | Production Supabase Storage catalog had no buckets at observation; manual logical backup helper exists but omits managed Auth/Storage, object bytes, Edge Function source/configuration, secrets and hosting assets. | No production bucket-backed user-file collection was found in the snapshot; backup copies are not user-scoped exports and the current backup helper is incomplete. | Inventory any later object store and all backups. Do not package whole-system backups as a user export. State excluded/unverified copies honestly. |

## 5. Production/staging inventory snapshot

The initial read-only catalog snapshot from 13 December 2026 recorded 17 production application tables and 19 staging application tables across the `public` and `private` schemas. A staging-only refresh on 14 December 2026 added seven empty production-derived relations, bringing the current staging catalog to 26 application tables; production remains at 17. All 17 production tables and all 26 current staging tables have RLS enabled. Production did not contain the R42 learning-record, tenant-governance or age-assurance tables. Those staging-only tables must not be described as current production account data.

The production `platform-api` function was observed active at version 24 with source SHA-256 `b38a00dafbd36312fcacc869c37870f18f4c29c867399c9b84d1aad7a47c0a73`. It is not tracked in the repository. The reviewed action set includes `summary`, `workspace_save`, `profile_save`, `contribution_mine` and `provider_mine`, but no account-wide export operation. The deployed PayPal subscription function was v30 and webhook v27; these are also provider-integration paths, not an account archive.

## 6. Export contract required before implementation

A future export should be a manifest-driven archive, not an unstructured `JSON.stringify(state)` dump. It must include:

1. An archive manifest with account-scoped request ID, generated time, export schema version, included categories, excluded categories, per-source status, row/item counts and SHA-256 checksums.
2. An explicit source-to-field allowlist for every database table and workspace section.
3. Owner scoping from verified Auth identity on the server. Never accept a client-provided user ID as the export authority.
4. A coordinated current-device snapshot for unsynced workspace data and parent-managed local data, with a clear incomplete result when unavailable.
5. Full payloads for the user's own provider/contribution/institutional submissions, not summary list responses.
6. Billing metadata limited to the user's own subscription. Provider payment instruments and unrelated webhook events remain outside the archive.
7. A per-category completion status: `completed`, `pending`, `retained`, `not_applicable`, `unverified` or `failed`.
8. Clear disclosures for external AI processors, operational logs, third-party records, global catalogue data, backups and any provider-held copies that cannot be packaged.

### Data that must never be exported

Passwords or password hashes, Auth access/refresh tokens, session secrets, one-time tokens, MFA secrets/recovery codes, private WebAuthn material, OAuth bearer tokens, API/provider keys, service-role credentials, internal environment secrets, another user's personal data, global system logs and the complete shared resource catalogue.

Where a user's record refers to another learner, guardian, reviewer or tenant member, include only the user's own relationship/decision data and redact the other person's personal fields unless an approved policy explicitly requires otherwise.

## 7. Hard release gates and tests

- The archive includes every production account-owned source in this matrix and proves no owned source was silently skipped.
- The server derives account identity from authenticated context and blocks cross-user/cross-tenant export.
- Synthetic fixtures cover cloud workspace, every workspace subsection, profile/Auth attributes, usage, entitlements, billing, institutional requests, provider submissions and resource contributions.
- Tests prove contribution exports include the original `records` payload and owner-scoped audit; provider exports include all own submitted fields.
- Parent-managed device state is included only when the originating device provides it; otherwise the receipt is incomplete.
- Oversized or stale workspace state cannot receive a complete export receipt without reconciliation.
- Secrets, tokens, passwords, other users' records and shared catalogue data are absent.
- Staging-only R42, tenant and age-assurance sources are conditionally included only after verified production migration and policy approval.
- External processor, log and backup exclusions are represented in the manifest, not hidden in fine print.

**Current decision:** account-wide export coverage remains **incomplete**. This PR is an evidence-backed design/test contract only. It does not deploy or expose an export endpoint, download user data, modify production data/schema, or authorize account deletion. The isolated R42 staging schema prerequisites were provisioned separately as described above.


## 8. Owner-approved release hold — 16 December 2026

The account owner explicitly authorized the lifecycle policy and confirmed that account export must remain unavailable to learners until its release conditions are met. This is the controlling disposition:

- The matrix remains **`status: "incomplete"`** with all 22 source categories represented and evidence gaps disclosed.
- The archive manifest must remain `incomplete`; `deployable` must remain `false`.
- The staging preview is not a learner-facing feature. In `einsteinminds-app.js`, `emRequestAccountExportPreview` is present only as a declaration-only helper and has no learner-facing call site. Its handler requires `ACCOUNT_EXPORT_PREVIEW_ENABLED=true`, validates the exact R42 staging project reference, returns 404 for a production project reference and always marks the archive incomplete/non-deployable. The actual runtime value of the staging enable flag was not inspected.
- Production has no `account-export-preview` Edge Function or account-wide archive route. Do not create or enable either until the owner-approved 22-category coverage, cloud/device reconciliation, access control, redaction, secret exclusion, integrity, expiry, and external processor/log/backup disclosures all pass.
- Any customer export control or archive endpoint introduced before those gates pass is a release regression and must fail CI.

The existing preview contract tests assert the disabled-flag behavior, production-project rejection, and `incomplete`/`deployable: false` receipt. These tests are not a substitute for complete source coverage or a production release approval.
