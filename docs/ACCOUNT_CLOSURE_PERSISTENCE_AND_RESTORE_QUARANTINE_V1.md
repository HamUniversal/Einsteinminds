# Durable account-closure persistence and restore quarantine v1

**Date:** 19 December 2026  
**Status:** migration and synthetic PostgreSQL integration test added to the guarded R42 architecture branch; not yet applied to hosted staging.  
**Policy baseline:** `governance/account-closure-lifecycle-decisions-v1.json` v1.1.0.  
**Release boundary:** no production schema, learner data, account, billing state or provider setting is changed by this design.

## What is now implemented in source

`supabase/r42/account_closure_persistence_v1.sql` adds a durable transactional persistence layer for the already synthetic-tested closure guardrails:

- A server-generated, opaque subject reference binds to an Auth subject. Its foreign key is `ON DELETE RESTRICT`, so direct Auth deletion is blocked until an approved closure receipt exists and an explicit service-only detachment step releases that binding.
- One idempotent closure operation per subject/request digest, with expected-version transitions and an append-only event journal.
- A seeded 22-category disposition register. Every category begins `pending`; no category is silently assumed to be personal, shared, absent, or deleted.
- Per-category disposition revisions with append-only change events. Completed and not-applicable categories require evidence; retained categories require an evidence reference, an approved retention-basis code and expiry.
- A service-only outbox with unique idempotency, `FOR UPDATE SKIP LOCKED` claiming, worker leases, expiry checks, compare-and-set settlement and normalized failure codes. It stores references/digests, not provider payloads, tokens or personal content.
- Backup inventory headers and snapshot rows. Empty inventories require explicit attestation; every listed pre-closure backup requires a verified expiry.
- Independent tombstone sidecar receipt records. Completion requires an external store reference, AES-256-GCM metadata, immutable-storage confirmation, read-back verification, a ciphertext hash, an envelope hash, and retention through the latest relevant backup expiry plus the owner-approved 30-day buffer.
- Restore quarantine records default to traffic disabled and provider egress blocked. In the current draft source, release is deliberately fail-closed: no replay RPC or direct service-role INSERT path exists for tombstone-applied receipts. A trusted executor and independently checked post-conditions are required before replay rows can be recorded or release can be enabled.
- Completion receipts are generated from the persisted 22-category ledger and five assurance gates, are SHA-256 hashed, expire no earlier than 365 days, and distinguish `completed` from `completed_with_retention`. Retained or not-yet-expired backups can never produce an all-data-erased claim.

The SQL RPCs are `SECURITY INVOKER`, pin an empty search path, and are executable only by `service_role`. All 14 tables have RLS enabled. The restore-replay evidence table is `SELECT`-only for `service_role`; there is no caller-asserted replay RPC and no direct INSERT grant. Other event, disposition-event, backup-snapshot, assurance, sidecar and completion-receipt evidence tables retain their append-only controls. No browser role has private schema usage or direct table access.

## Safe behavior

This migration does not delete Auth users, rows, Storage objects or provider-held data. It does not cancel PayPal subscriptions, send external deletion requests, write to an external sidecar, or release a restore. It persists requests, evidence and queue work only. No outbox worker is deployed, so no external side effect can be dispatched by this migration.

A closure cannot reach `closed_with_receipt` until all 22 source categories are resolved, all five cross-system assurance classes are verified, all outbox tasks are processed or explicitly cancelled, the backup inventory is complete, the independent encrypted sidecar has a verified read-back and sufficient retention, and pre-closure backup retention is explicitly represented. The final identity-binding detach RPC is separately gated on the persisted completion receipt.

## Test coverage

`scripts/test-account-closure-persistence.sql` uses only synthetic Auth users in a rollback transaction. It verifies:

- all closure tables have RLS and browser roles have no schema/table/RPC access;
- every RPC is `SECURITY INVOKER`, empty-search-path and service-role-only;
- append-only evidence tables deny update/delete/truncate;
- 22 categories are inserted as pending;
- duplicate request and event retries are idempotent;
- stale and blocked transitions fail closed, and a blocked request resumes only with resolution evidence;
- the outbox is uniquely enqueued, leased and settled by its lease owner;
- premature completion fails while categories and evidence remain unresolved;
- a restore remains blocked even when all caller-supplied release flags are true if there is no trusted tombstone-replay receipt; the SQL test asserts that no replay receipt can be inserted by `service_role`;
- an Auth deletion attempt is blocked while the subject binding is still attached.

The test does **not** simulate real learners, providers, billing, real deletion or a real external encrypted sidecar. CI runs it against disposable local Supabase only.

## Remaining real-world integrations and evidence

This source layer is not a complete closure product. It still requires a reviewed JWT-verified request/administration endpoint; account freeze/session revocation; real first-party disposition adapters; PayPal status-confirmed cancellation; processor-specific disposition evidence; a privacy-minimized operational-log inventory; backup inventory/expiry evidence; a production-grade external key-management and encrypted immutable sidecar implementation; verified sidecar download/read-back; restore replay against a disposable target; and an operator-signed restore validation receipt.

The existing Dropbox-synced encrypted backup image is not, by itself, a per-account tombstone store or proof of read-back/immutability. No existing unrelated R2 bucket is assumed to be available for Einstein Minds. Until an actual independent sidecar backend and key-management path are configured and tested, the database deliberately cannot complete a closure.

The account-wide export remains incomplete, `deployable: false`, staging-only and unavailable to learners. R42 learner-record collection remains disabled in production. No hosted staging migration, function deployment, export activation or production release is authorized by this source addition alone.

## Hosted R42 staging deployment and verification — 19 December 2026

The persistence migration has now been applied successfully to the isolated R42 staging project as migration version `20261218193846` (`r42_account_closure_persistence_v1`). It has **not** been deployed to production.

Read-only staging catalog checks confirmed:
- All 14 closure/restore tables have RLS enabled.
- The `private` schema has no `USAGE` for `anon` or `authenticated`; all new tables deny browser-role SELECT.
- All 12 RPCs are `SECURITY INVOKER`, pin an empty search path and are executable only by `service_role`.
- Append-only closure events, disposition events, assurance evidence, backup snapshots, tombstone sidecar receipts and completion receipts deny service-role UPDATE/DELETE. The tombstone-replay table denies service-role INSERT, UPDATE and DELETE until a trusted executor is implemented.
- The 22 category definitions are present. No subject refs, closure requests/events/dispositions, outbox rows, backup inventory entries, sidecar receipts, completion receipts or restore-quarantine records exist.

The same SQL integration test was executed against staging inside a rollback-only transaction and returned:
`PASS: account closure is durable, idempotent, versioned, service-role-only; restore remains fail-closed until a trusted tombstone executor exists.`
A follow-up read-only count confirmed **zero** synthetic Auth users, subject refs, closure operations, events, dispositions, outbox items, backup snapshots, sidecars, receipts or quarantines remained. This staging test did not perform a real account closure, provider request, backup upload, Auth deletion or restore.

The latest full GitHub Actions run for the matching code/test head is #1853 and was still completing local-stack cleanup at the evidence capture moment; no failure was present and 77 validation steps had succeeded. Do not describe that workflow as fully completed until GitHub reports the run conclusion.

### Remaining operational limits

- No JWT-verified account-closure request/status UI or administrator workflow is deployed.
- No app-wide activity freeze/session revocation is wired to closure state.
- No outbox consumer or provider/PayPal adapter is deployed; queue records cannot cause external side effects.
- The sidecar table stores an external-storage receipt, not the encrypted tombstone itself. No independent immutable object store, external KMS binding or read-back adapter has been configured.
- No backup inventory/expiry feed or restore-time quarantine hook is connected to Hostinger or Supabase restore operations.
- No restore rehearsal has replayed an actual independent tombstone into an isolated restored copy.

Therefore the durable state machine and release gates are deployed to staging and verified with synthetic tests, but real account closure, complete provider disposition and full-platform recovery remain blocked. Learner export remains `incomplete`, `deployable: false`, staging-only and unavailable. R42 collection remains disabled in production.

## Draft-branch replay hardening — 19 December 2026

The latest guarded source revision removes `public.record_account_restore_tombstone_replay_v1`, which previously accepted a caller-supplied `p_disposition_applied` boolean without executing deletion or verifying post-conditions. The service role now has SELECT but not INSERT permission on `private.account_restore_tombstone_replays`. The SQL integration test verifies that the former RPC is absent, direct receipt insertion is denied, and the restore-release RPC still rejects an all-true caller assertion when the replay count is not independently satisfied.

This is a fail-closed safety improvement, **not** completion of tombstone replay. No trusted restore executor has yet been implemented. The source-only hardening has not been deployed to hosted staging or production; the earlier staging test result in the historical section above applies to the earlier revision and is not validation of this latest branch head.

### Automated local Auth deletion integration test added

`scripts/test-auth-hard-delete-cascade.mjs` is now wired into the disposable local Supabase CI workflow. It creates a synthetic confirmed user through the local Auth Admin API, signs in to generate a real local session and refresh token, verifies their session relationship, then hard-deletes the user through GoTrue. It asserts that the user, sessions and session-linked refresh tokens are gone. It also inserts one synthetic flow_state row, verifies that GoTrue leaves it behind, explicitly purges it as the closure executor must, and asserts that no row remains.

This CI integration test has been added to source but its latest exact-head workflow result is still pending. It is not evidence of a production/hosted deletion, provider deletion, real backup restore or complete platform recoverability.

## Versioned tombstone sidecar contract — draft source addition

The v1 envelope stored a category-disposition digest but not the 22 category dispositions themselves. A digest detects tampering; it cannot tell a restored pre-closure database what each category must do. The new source-only v2 envelope therefore carries all 22 minimized category dispositions: category, terminal status, evidence reference, and, only for retained categories, the approved retention-basis code and expiry. It also carries the aggregate category digest, backup inventory evidence/reference list, closure/subject/tombstone references, retention horizon, policy version, and an integrity hash. It contains no email, Auth UUID, prompts, transcript, credentials or provider payload.

The v2 creator/verifier is isolated in supabase/functions/_shared/account-tombstone-envelope-v2.mjs and has a synthetic test. CI validates canonical ordering, complete category coverage, only terminal category states, allowed retention codes, retention metadata consistency, the prohibition on a false all-erased claim, and hash tampering. This is the v2 manifest format. The follow-on account_restore_replay_v2.sql migration adds durable replay-target, per-category disposition and release-check tables, with service-only persistence functions. These SQL structures are source-only and applied in disposable CI; no external AES-256-GCM/KMS/object-store adapter, production category adapter, Auth Admin worker or restore hook is connected. No actual tombstone has been encrypted, uploaded or replayed.

The migration now explicitly drops the former v1 caller-asserted replay RPC when applied as an upgrade, and keeps direct service-role INSERT on the replay-receipt table revoked. This source revision has not been applied to hosted staging or production.

## Trusted replay orchestration contract — source-only

`supabase/functions/_shared/account-tombstone-replay-v2.mjs` defines an adapter-driven orchestration contract. It validates quarantine and manifest scope, verifies the sidecar read-back metadata, calls a decryption adapter, verifies the v2 envelope and target-snapshot membership, prepares/resumes a durable replay target with the subject binding detached, applies and verifies the 20 non-Auth categories plus the dedicated managed-Auth-security disposition, explicitly purges `auth.flow_state`, calls GoTrue hard-delete, verifies the user/session/refresh-token/flow-state and category post-conditions, rechecks that provider egress remains blocked, and only then writes and reads back a replay receipt. An existing matching verified receipt is treated as an idempotent no-op only after postconditions and quarantine are rechecked.

The orchestrator recomputes SHA-256 over ciphertext bytes before decryption, requires a 12-byte AES-GCM IV and a valid opaque key reference, and binds the persisted receipt read-back to the exact envelope integrity hash. Synthetic tests reject corrupted ciphertext before the decrypt adapter is called. The orchestrator itself does not connect to a database, Auth API, KMS or external object store. The synthetic adapter tests use a fixture plaintext and mock adapters; they do not encrypt/decrypt a real sidecar or apply real category deletions. The durable replay-target/disposition/release-check schema and SQL state transitions exist in source. They do not yet have a deployed worker or production database/Auth/storage adapters. This contract must not be described as an operational replay system until each adapter has a reviewed implementation and isolated integration test.

## Evidence-bound restore release gate — source-only

The v2 migration removes the old release RPC that accepted six caller-supplied boolean flags. Restore release now requires six append-only evidence records (Auth, RLS, foreign keys, billing links, learner export disabled, and provider egress) with opaque evidence references and SHA-256 digests. The release function reads these records itself, confirms all expected tombstone receipts are applied and hash-bound, confirms no replay target remains pending, and only then changes the quarantine state. The service role has SELECT but no direct INSERT/UPDATE/DELETE privilege on the release-check table; only the service-role-only evidence-recording RPC can append checks.\n\nThis is still a trusted server-side evidence boundary. It does not autonomously inspect external billing, provider contracts, ZDR controls or physical backup expiry; each check must point to real independently verified evidence before a production release could be authorized.

## Latest source status — 19 December 2026

The replay SQL migration was rebuilt as one 688-line transaction after CI identified a duplicated/trailing fragment in the prior draft file. The current source head is `68dd3ed49ac449466b658c56141d1d3894c4c018`; it contains one `COMMIT;` and ends at that transaction boundary. This clean file has not yet passed a fresh exact-head migration run. No hosted staging or production migration occurred.

The retained tombstone sidecar is constrained to `completed_with_retention` and `allDataErasedClaimAllowed=false`, because it must remain available until every pre-closure backup has expired plus the 30-day buffer. It is not the final all-data-erased completion receipt.

The evidence-hash release rows are trusted server attestations, not independent proof created by PostgreSQL. The CI uses synthetic evidence hashes. Contract acceptance, Groq Global ZDR, Cloudflare DPA and telemetry controls, PayPal cancellation receipts, provider deletion receipts, and physical backup expiry remain independently unverified. Learner account export remains disabled/unavailable.

## Exact-head local replay integration result — 19 December 2026

CI run #1897 for source head `4db367b1e6f23991e5a9067df6c72c30c79f7d61` completed successfully with 89/89 steps and no failures: https://github.com/HamUniversal/Einsteinminds/actions/runs/50491537146.

The run applied the single-transaction 688-line replay migration on disposable Supabase/PostgreSQL, passed the closure/replay SQL and ACL suite, created and signed in one synthetic local GoTrue account, confirmed its session and refresh-token records, prepared a restore target with all 22 category dispositions, detached its restored subject mapping, purged `auth.flow_state`, hard-deleted through the Auth Admin API, purged a deliberately late `flow_state` row, verified the Auth user/identity/session/refresh-token/flow-state residuals were clear, recorded and read back the hash-bound replay receipt, recorded all six synthetic release checks, and released only the synthetic quarantine. The local Auth/JWT/Edge Function/RLS integration and isolated-stack cleanup also passed.

This proves the SQL replay ledger and local Auth deletion sequence on synthetic CI data. It does not prove that external category adapters have deleted real provider data, that a real encrypted sidecar has been stored/retrieved/decrypted, or that any account-specific contract, ZDR, telemetry, PayPal cancellation, provider deletion or physical backup expiry is complete. Release-check hashes in CI are synthetic attestations, not independent external evidence. No hosted staging or production migration/deletion/deployment occurred.