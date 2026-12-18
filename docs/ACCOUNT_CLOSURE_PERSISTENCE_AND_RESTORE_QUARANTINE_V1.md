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
- Restore quarantine records default to traffic disabled and provider egress blocked. Release requires a verified sidecar manifest, exact replay-count reconciliation, every tombstone marked applied, and explicit Auth, RLS, foreign-key, billing-linkage, export-disabled and provider-egress validation results.
- Completion receipts are generated from the persisted 22-category ledger and five assurance gates, are SHA-256 hashed, expire no earlier than 365 days, and distinguish `completed` from `completed_with_retention`. Retained or not-yet-expired backups can never produce an all-data-erased claim.

The SQL RPCs are `SECURITY INVOKER`, pin an empty search path, and are executable only by `service_role`. All 14 tables have RLS enabled. Event, disposition-event, backup-snapshot, assurance, sidecar, completion-receipt and tombstone-replay evidence tables are append-only for `service_role`. No browser role has private schema usage or direct table access.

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
- a restore cannot be released while tombstone replay count is incomplete, and can be released only after all synthetic gates pass;
- an Auth deletion attempt is blocked while the subject binding is still attached.

The test does **not** simulate real learners, providers, billing, real deletion or a real external encrypted sidecar. CI runs it against disposable local Supabase only.

## Remaining real-world integrations and evidence

This source layer is not a complete closure product. It still requires a reviewed JWT-verified request/administration endpoint; account freeze/session revocation; real first-party disposition adapters; PayPal status-confirmed cancellation; processor-specific disposition evidence; a privacy-minimized operational-log inventory; backup inventory/expiry evidence; a production-grade external key-management and encrypted immutable sidecar implementation; verified sidecar download/read-back; restore replay against a disposable target; and an operator-signed restore validation receipt.

The existing Dropbox-synced encrypted backup image is not, by itself, a per-account tombstone store or proof of read-back/immutability. No existing unrelated R2 bucket is assumed to be available for Einstein Minds. Until an actual independent sidecar backend and key-management path are configured and tested, the database deliberately cannot complete a closure.

The account-wide export remains incomplete, `deployable: false`, staging-only and unavailable to learners. R42 learner-record collection remains disabled in production. No hosted staging migration, function deployment, export activation or production release is authorized by this source addition alone.
