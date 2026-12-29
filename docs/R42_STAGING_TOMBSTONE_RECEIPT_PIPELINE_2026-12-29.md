# R42 staging tombstone receipt pipeline — 29 December 2026

## Receipt integrity

The staging tombstone publication path binds the AWS receipt to the immutable work payload for the exact leased `tombstone_publish` outbox item.

The worker reads the payload through the service-only lease-aware RPC and forwards its SHA-256 with the closure ID, outbox ID, lease version and worker reference. The private bridge requires the reserved synthetic Supabase Auth RS256 identity, exchanges that token through the restricted AWS STS role, invokes only the recovery Lambda, validates the returned S3 Object Lock receipt, and writes the database receipt through the atomic completion RPC.

The atomic completion transaction verifies:
- Exact closure, outbox item, active lease owner and version.
- Payload SHA-256 equals both the supplied receipt hash and the digest of the immutable payload row.
- The payload is for this closure and the expected tombstone destination, contains 22 disposition records, and is within the synthetic-staging scope.
- AWS bucket, region, pinned KMS key, AES-256-GCM envelope, S3 version ID, checksums, authenticated read-back, COMPLIANCE retention and zero personal-data/provider/Auth-deletion effects.
- Closure subject and tombstone references match the payload and receipt.

It then writes one immutable execution-evidence row, inserts the verified sidecar and settles that exact outbox task in one transaction. A retry after a lost response returns the original evidence and does not create another evidence or sidecar row.

## Backup inventory boundary

The envelope allows an empty snapshot-reference list only for the explicit no-preclosure-backups attestation already accepted by the service-only tombstone enqueue gate. The payload must still contain inventory evidence, all 22 category dispositions and their evidence references, and the database completion path still enforces the approved retention horizon.

Database IDs remain opaque prefixed references (`clo_`, `sub_`, `evd_`, `snap_`). Synthetic identity is established by the exact confirmed synthetic Auth subject and RS256 JWT, while tombstone and request IDs remain deterministic `tmb_synth_` and `req_synth_` references.

## Validation and deployment boundary

The atomic SQL test runs in a transaction and rolls all synthetic fixture rows back. It verifies wrong-lease and invalid-receipt rejection, exact payload-hash binding, one evidence row, one verified sidecar, outbox settlement and idempotent replay.

This is Acceptance/staging engineering. Production Supabase, production Auth identities, learner records, provider accounts and production traffic are not used or modified by these changes. Both Edge Functions retain gateway JWT verification. A live authenticated federated smoke test still requires an independently available session for the reserved synthetic Acceptance identity; no token minting or JWT-verification bypass is permitted.
