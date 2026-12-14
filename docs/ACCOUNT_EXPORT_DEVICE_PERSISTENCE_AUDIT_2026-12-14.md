# Account Export Device Persistence Audit — 14 December 2026

**Status:** Evidence and regression-guard update only. The account archive remains incomplete and non-deployable.  
**Production impact:** None. PR #127 is a source-only preview-handoff hardening change and is not deployed to production. No production rows, policies, secrets, feature flags or deployments were changed. Separately, the staging preview remains deployed as version 2 with JWT verification enabled and its runtime feature flag off; PR #127 did not redeploy or enable it. The production database review below was metadata-only.

## 1. Scope and evidence

Static source review covered:

- `index.html` (root application shell)
- `einsteinminds-app.js` (Git blob `344f799494b9b9d4cd241e23407f11f26b68286a`)
- `ask-math-renderer.js`
- `ask-send-reliability.js`
- `classic/index.html`
- `einsteinminds-resource-network.js` (Git blob `a968d3f5a91102e92a5a3518f899a1ce5b452743`)
- the account-export device handoff, workspace validator, preview handler and source manifest

The root shell explicitly loads the main app, math renderer and Ask send-reliability helper. The separate resource-network module is loaded by `classic/index.html`; it is not directly referenced by the root `index.html` shell. It therefore remains a real repository/Classic-workspace persistence source, but should not be described as proven active in the current root runtime without a separate runtime trace.

Production database inspection queried only `information_schema.tables` and `information_schema.columns`. It confirmed 17 application tables across `public` and `private`; no workspace, learner, profile, Auth, billing or other customer rows were queried.

## 2. Browser persistence map

| Source | Observed behavior | Account-export treatment |
|---|---|---|
| Main app in-memory state | Ordinary signed-in workspace data is held in the running app state. The export helper synchronizes the active Ask thread, then clones this live state for a current-device snapshot. | Preserve as a separate device snapshot. It is not a cryptographically attested browser statement and does not prove all source coverage. |
| Cloud workspace | `emWorkspacePayload()` sends the ordinary signed-in workspace through the authenticated `platform-api` `workspace_save` action. Saves are debounced by 900 ms. The preview handoff now calls `emFlushCloudBeforeSignOut()` before device capture, cancelling the pending debounce and persisting the current owner workspace; a busy or failed save aborts preview generation. The server source snapshot is still a separate PostgreSQL statement snapshot. | Preserve cloud and device versions separately; do not use last-write-wins. The flush closes the ordinary debounce gap but does not make the browser and database snapshots atomic or attest browser state. |
| Parent-managed learner workspace | Stored at `einsteinminds.parent-local.<userId>` in localStorage. Personal child state is deliberately not included in the parent's cloud workspace. The export helper refreshes this exact key and fails closed if the write cannot be confirmed. | Require the originating authenticated device. Never substitute a stale cached copy after a failed refresh. |
| Shared root-app browser store | `einsteinminds.pure.v1` is rewritten with device preferences and limited guest state; ordinary signed-in learner content is deliberately stripped from this shared key. | Do not treat this key as a complete account backup. |
| Auth session | Supabase Auth storage uses a dynamic key in localStorage or sessionStorage depending on the remember/session-only choice. The marker `einsteinminds.session.v1` records that choice; an in-memory fallback also exists. | Exclude all tokens, sessions and credential material. |
| Main-app saved-resource metadata cache | `einsteinminds.saved-resource-cache.v1` stores up to 400 resource-card metadata entries in a browser-wide cache. It is not namespaced by authenticated user. | Exclude the whole cache. Use only saved IDs already present in the authenticated account workspace, and only after their schema is validated. |
| Separate Classic resource-directory saved list | `einsteinminds-resource-network.js` stores IDs under `einsteinminds.resource-directory.saved.v1`. Its `getSavedIds`/`setSavedIds` functions use a single browser-wide key without an authenticated-user namespace. `classic/index.html` loads this module. | Exclude from any account archive. The list can span multiple users or guest sessions on a shared browser. Ownership cannot be inferred from the resource IDs. |
| Imported files and generated downloads | Avatar/profile image and CV/file import paths read user-selected files into app state. Ask-thread and text exports create transient Blob downloads. | Imported content is covered only to the extent it is retained in a validated account/device workspace field. A generated download is not a durable browser source. |

### Browser API coverage boundary

No IndexedDB, Cache API storage (`caches.open`), service-worker storage, cookie API or `navigator.storage` persistence calls were found in the audited root shell and listed JavaScript modules. This is a statement about those inspected files only, not a claim that browsers, extensions, operating systems or external services hold no other copies.

## 3. Snapshot provenance and sync limitations

The current-device helper verifies that the active Supabase Auth session, app account ID and loaded workspace owner agree. Before device capture it calls `await emFlushCloudBeforeSignOut()`, which cancels the pending debounced save and persists the current owner workspace; preview generation aborts when a save is already busy or the write fails. It then calls `askSyncActiveThread()` and captures ordinary signed-in content from live memory. For parent-managed accounts it refreshes and reads only the exact user-keyed localStorage entry. These checks close the normal debounce gap and protect account selection; they do **not** cryptographically attest that the browser snapshot is authentic or complete.

The submitted `revision` is currently `String(state.cloudSavedAt || Date.now())`. This is not a content hash, a monotonic workspace revision, nor independent proof of the snapshot capture time. Although the preview helper now flushes the cloud writer before collecting device state, the server's PostgreSQL snapshot is captured by a separate statement and the browser snapshot is captured in a separate client operation; the two captures are not one atomic transaction. A concurrent edit during the handoff can still make the browser snapshot differ from the flushed cloud payload. Therefore:

- cloud and browser snapshots may still differ; parent-managed learner content is intentionally device-only, and concurrent edits can race with the handoff;
- the PostgreSQL snapshot and browser snapshot are not one atomic transaction;
- the browser revision value must not be represented as proof of consistency;
- `deviceSnapshotAttestation` remains `not_cryptographically_attested`;
- the preview remains incomplete, even when both snapshots are supplied.

A server-issued hash can detect later payload changes, but it does not authenticate the browser's claim about the original state.

## 4. Owner-scoped database source boundary

The metadata-only production catalog review confirmed 17 application tables. The account source map has explicit owner-scoped reads for identity/profile/workspace, daily Ask usage, entitlements, local subscription metadata, institutional access requests, provider submissions and contributor-owned submissions with their child items/audit rows scoped through owned submission IDs.

The following production tables are shared or operational and have no direct account-owner key in the observed schema; they must not be copied wholesale into an individual archive:

- Shared resource catalogue: `resources`, `resource_categories`, `resource_category_links`, `resource_sources` and `resource_verification_evidence`.
- Global outbound telemetry: `resource_outbound_events`.
- Global PayPal processing ledger: `paypal_webhook_events`.

Other fields remain minimized or excluded where they identify internal operators or other people, including entitlement `created_by`, provider `reviewed_by`, contribution audit `actor_id` and free-form audit notes. Child contribution items and audits are resolved through the authenticated user's owned submission IDs; a table name alone is never treated as proof of ownership.

## 5. Release implications

1. Keep both unscoped resource-directory keys out of the personal archive until the product has a verified per-account saved-resource source and migration/isolation design.
2. Keep current-device snapshots separate from database snapshots and keep the non-attested provenance disclosure.
3. Replace the current time-like `revision` with explicit capture metadata only as a separately reviewed contract change; do not label it cryptographic proof.
4. Complete workspace-schema and unsaved-state coverage before changing archive completeness.
5. Verify hosted synthetic Auth preview behavior separately from disposable local CI tests.
6. Finish provider-retention, runtime-log, backup, data-lifecycle, privacy and account-closure decisions before any production promotion.

**Conclusion:** the current implementation can collect a useful authenticated cloud/device preview. PR #127 closes the ordinary pending-debounce gap by flushing the authenticated cloud workspace before device capture and failing closed on busy/failed sync, but the separate snapshots remain non-atomic and browser provenance is not cryptographically attested. The archive therefore cannot yet be certified complete; the preview remains default-off and no production export route is enabled.
