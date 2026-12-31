# Account-closure orchestration guardrails — source-only layer

**Date:** 18 December 2026  
**Status:** Isolated, synthetic-tested source layer; not deployed and not connected to a database.  
**Policy source:** `governance/account-closure-lifecycle-decisions-v1.json` v1.1.0, owner-approved 16 December 2026.

## What this layer provides

`supabase/functions/_shared/account-closure-guardrails.mjs` is a dependency-free, side-effect-free set of helpers for a future closure orchestrator:

- Creates a privacy-minimized closure record using opaque server-issued subject/closure references and a SHA-256 idempotency-key digest. It rejects extra fields such as email, raw Auth IDs, prompts, transcripts, and credentials.
- Calculates sequential lifecycle transitions with an expected record version, append-only event reference, actor/evidence references, and unique event ID. It rejects skipped phases and stale versions. A blocked workflow can resume only to its exact saved phase with a separate resolution reference.
- Prevents the `closed_with_receipt` phase unless every required category is dispositioned, all required cross-system evidence gates pass, and the receipt's retained-data wording matches the disposition.
- Allows `completed_with_retention` only where each retained category supplies an evidence reference, expiry date, and an explicitly approved retention-basis code. That outcome can never carry an “all data erased” claim.
- Calculates tombstone retention from a complete backup inventory. Every pre-closure backup must have a verified expiry. The retention end is the latest verified expiry plus the owner-approved 30-day buffer. An empty backup list requires a separate explicit inventory attestation.
- Creates a privacy-minimized, checksum-verifiable tombstone sidecar envelope containing opaque references and evidence digests only.
- Creates outbox tasks without payload copies, provider URLs, tokens or personal data; calculates versioned worker leases and settlement transitions using normalized error codes only.

The synthetic suite is `scripts/test-account-closure-guardrails.mjs`. It tests monotonic transitions, blocked/resume behavior, idempotent event replay, stale-version rejection, completion gates, retained-category wording, outbox lease ownership/retry, backup expiry/tombstone retention and checksum tampering.

## Persistence adapter contract — still required

These are pure calculations. A real database adapter must perform the following atomically:

1. Insert or retrieve the closure record using a unique idempotency-key hash.
2. Append the event journal row with a unique event ID in the same transaction as a compare-and-set update of the closure record's expected version.
3. Claim an outbox task using a conditional update on its expected version/state/lease. Only one worker may own a lease.
4. Settle an outbox item with a conditional update matching the expected version and current lease owner. Expired workers must not overwrite newer attempts.
5. Persist per-category dispositions and evidence references without raw personal content.
6. Write the tombstone envelope to an **independent, encrypted, append-only sidecar store** and verify its checksum. A tombstone in the same database backup is not sufficient.
7. Start every restore in quarantine, replay and reconcile the sidecar before enabling Auth access, learner traffic, scheduled work or provider egress.

The required compare-and-set metadata is returned by the helpers. These functions do not themselves create a transactional guarantee; that guarantee belongs to the future storage implementation and its real concurrency tests.

## Explicit non-actions

This PR does not add a Supabase migration, table, trigger, database function, Edge Function endpoint, account deletion handler, Auth deletion, billing cancellation, provider deletion request, email, external storage bucket, tombstone upload, receipt delivery, setting change, or production deployment. The helper is not wired to the live application or Supabase project.

No R2 or new storage bucket is assumed. The existing unrelated R2 bucket remains outside Einstein Minds. No learner export or R42 learning-record feature is enabled.

## Release conclusion

This source layer makes the policy state machine and safety calculations executable and testable. It does **not** establish that account closure, data erasure, provider deletion, backup expiry, or restore replay are implemented. Those capabilities remain blocked until the transactional persistence adapter, independent sidecar store, quarantine/replay and full synthetic integration matrix are completed and separately approved.
