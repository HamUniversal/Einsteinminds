# Production account-closure persistence foundation — 28 December 2026

## Purpose

Promote the previously isolated/tested account-closure persistence schema into production as an additive, fail-closed foundation.

## What the migration adds

- 14 private schema tables for subject references, the 22-category disposition catalog, closure operations/events, idempotent outbox, backup inventory/snapshots, assurance evidence, encrypted tombstone sidecars, completion receipts, and restore quarantine/replay.
- RLS on every private table and least-privilege service-role grants.
- 10 `SECURITY INVOKER` functions with empty search path for request creation, state transition, dispositions, outbox enqueue/claim/settle, restore quarantine, sidecar attestation, finalization, and subject detachment.

## What it does not do

- It does not delete Auth identities, profiles, workspaces, learning records, Storage objects, runtime logs or backups.
- It does not call PayPal, Groq, Cloudflare, OpenAI or any external service.
- It does not add or enable the production request endpoint, outbox consumer, worker, scheduler or provider adapters.
- It does not create a completion receipt automatically.

The migration is a persistence schema only. No account closure is initiated by applying it.

## Receipt safety

The finalizer remains fail-closed unless all 22 category dispositions and five assurance proofs exist; backup inventory and expiries are independently verified; an immutable encrypted tombstone sidecar has passed readback; and every outbox task is settled. The finalizer distinguishes completion with retention from full erasure and does not permit an all-data-erased claim while retained data remains.

## Validation and deployment

- Version `20261227170950` follows the verified 40-entry production migration ledger.
- Applied source hash is pinned in the 41-entry manifest until the migration is applied and its production ledger entry is read back.
- CI stages the 29-entry historical production baseline and all 12 post-baseline migrations into isolated local Supabase, runs backend grant and Auth/JWT/RLS checks, then replays all 52 staging SQL sources.
- This candidate must pass those checks before merge. After merge, it must be applied to production and its exact migration version reconciled in the production ledger. Worker/adapters remain gated.
