# R42 staging account-closure outbox executor v1

**Status:** staging-only implementation; synthetic identities only.  
**Target project:** \`vtxgzbpywzfsxuqrbcfn\`.  
**Production:** not deployed; no production accounts or services are modified.

## Execution model

1. The authenticated request endpoint verifies the caller against Supabase Auth and accepts only confirmed addresses ending in \`@example.invalid\`.
2. It persists the closure request using \`create_account_closure_request_v1\`.
3. It invokes \`account-closure-outbox-worker-staging\` server-to-server using the staging service-role client. The worker requires the exact service-role bearer value, re-checks the staging project ref and re-verifies the synthetic Auth user.
4. \`enqueue_account_closure_workflow_v1\` creates four initial evidence-gathering work items and immutable \`wrk_\` payload records. Enqueue is idempotent. Tombstone publication is deliberately excluded and is created later only by the evidence-gated \`enqueue_account_closure_tombstone_task_v1\` RPC.
5. \`claim_account_closure_outbox_for_closure_v1\` leases only work for the closure being drained, using row locking / \`SKIP LOCKED\`. Each settlement checks the worker identity, lease expiry and optimistic version.
6. Every execution attempt records bounded JSON evidence and a SHA-256 digest in append-only \`account_closure_execution_evidence\`. Evidence writes and the final Auth-deletion marker require a live outbox lease. Unsupported operations are retryable; no provider deletion is inferred.
7. A \`paypal_subscription_cancel\` task is marked \`not_applicable\` only after the staging database lookup succeeds and returns no subscription rows for that synthetic Auth user. If any row exists, this build does not call PayPal; it leaves a retryable blocker.
8. Provider, runtime-log, backup-inventory and tombstone jobs remain retryable until their respective authenticated adapters and independent receipts are configured.
9. After the existing lifecycle gates create a hash-bound closure receipt, \`prepare_account_auth_deletion_v1\` creates or resumes a crash-safe target, the worker detaches the subject reference, then \`enqueue_account_auth_deletion_task_v1\` adds an \`auth_identity_delete\` job. Preparation is resumable if the worker crashes before detachment: a pending target is returned while the subject is either still active (detachment resumes) or already detached (deletion resumes), after matching the target to the synthetic subject.
10. The worker calls Supabase Auth Admin \`deleteUser\` only for that prepared synthetic target, verifies the user is absent, records hash-bound evidence for the same leased job, and marks the target deleted while clearing the raw Auth UUID. The marker is bound to the immutable evidence row via FK and checks. Retry after marker commit but before queue settlement requires fresh live-lease evidence and remains idempotent.

## Fail-closed rules

- The worker rejects requests for any project other than \`ndbqwonnbxhrcgzhnulb\`.
- Browser roles cannot execute queue, evidence, or deletion RPCs. New private tables have RLS enabled and grants only for \`service_role\`.
- Neither the request endpoint nor worker accepts caller-supplied Auth UUIDs, subject references, or closure IDs other than a validated closure reference.
- A user without the reserved, confirmed synthetic domain is rejected before enqueue. For local CI only, a test flag is accepted only when the Supabase URL is plain HTTP and host is exactly \`127.0.0.1\` or \`localhost\`; it cannot enable any remote endpoint.
- Auth hard deletion is not available until \`closed_with_receipt\`, an existing completion receipt, a prepared synthetic target, detached subject reference, and closure-scoped leased Auth-deletion task are checked. Marker evidence must be immutable, hash-valid, and verified absent.
- A missing provider adapter becomes a retryable failure. It is never represented as a provider deletion receipt.
- The worker does not claim global session revocation or activity freeze. Existing access-token JWTs may remain valid until expiry; this endpoint does not by itself install application-wide authorization denial.

## Active acceptance environment — 29 December 2026

The earlier R42 staging project `ndbqwonnbxhrcgzhnulb` is currently `INACTIVE`. The separate acceptance project `vtxgzbpywzfsxuqrbcfn` (Einsteinminds-R42-Acceptance, us-west-1) is `ACTIVE_HEALTHY` and has the reviewed closure persistence, v2 replay and outbox migrations applied.

A read-only database inventory confirmed the 22-category catalogue and the required closure, outbox, payload, evidence, subject-reference and receipt tables. At inventory time, closure operations, events, outbox rows, work payloads, execution evidence, receipts, quarantines, replay targets and replay receipts all contained zero rows.

The request and worker adapters are now pinned to this exact acceptance project. The previous paused project and production project remain rejected. This does not activate a learner-facing control and does not authorize real-account work.

## Current unimplemented adapters and release gates

The staging worker deliberately does not yet call PayPal when a subscription exists, Groq/other AI processors, Cloudflare/host log sinks, Supabase/Hostinger backup inventory, or AWS/other immutable tombstone storage. These tasks stay blocked/retryable until their credentials, exact environment routing, scoped deletion operations and independently verifiable receipts are integrated.

The existing full lifecycle still requires the learner export and all 22 category dispositions, five cross-system assurance records, backup inventory/expiry evidence and independently read-back-verified encrypted tombstone sidecar before a closure receipt can be issued. Therefore the code is not an authorization to delete real learner accounts and does not make account deletion production-ready.

## Retry behavior

The request endpoint starts one bounded worker drain after a successful request. A repeated idempotent request can kick the worker again. Queue rows retain their lease, attempts, next-attempt time and normalized last-error code. This branch does not install an unattended scheduled retry trigger; scheduled execution requires an approved secret-management and scheduler configuration.

## Test coverage

- Synthetic HTTP adapter tests: service-role-only access, staging-project guard, synthetic identity verification, idempotent queue start, separate lease ownership, retry scheduling and post-receipt Auth deletion verification.
- Transactional PostgreSQL tests: synthetic Auth fixtures, deterministic four-job initial enqueue, immutable payload-hash verification, independent closure-scoped leases, wrong-owner settlement denial, retry scheduling, payload-to-task binding, unleased evidence rejection, false/missing evidence rejection, hash/subject mismatch rejection, resumable target preparation after a simulated crash before detachment, idempotent Auth-deletion attestation across a fresh lease/actor after a simulated settlement crash, and rollback of all fixtures.
- A local CI-only end-to-end test drives the actual Edge Function worker against a loopback Supabase stack: it creates and signs in a disposable `@example.invalid` identity, uses an explicitly test-only receipt to isolate the downstream executor, invokes the worker, and verifies GoTrue Admin hard deletion, identity/session/refresh-token cascade, detached subject binding, cleared raw Auth ID, immutable execution evidence and processed outbox settlement. The CI-only escape hatch requires an explicit environment flag and a literal loopback HTTP host; it cannot enable a remote or production endpoint.
- GitHub Actions also runs the independent GoTrue deletion/refresh-token cascade and full Auth/JWT/Edge Function/RLS integration tests.

## Current staging migration additions

- `r42_account_closure_outbox_executor_v1`
- `r42_account_closure_auth_user_verification_grant_v1`
- `r42_account_closure_outbox_claim_scoped_v1`
- `r42_account_closure_outbox_payload_binding_v2`
- `r42_account_closure_auth_deletion_evidence_binding_v2`
- `r42_account_closure_execution_evidence_lease_v2`
- `r42_account_closure_auth_deletion_idempotent_retry_v3`
- `r42_account_closure_auth_deletion_prepare_resume_v4`
- `r42_account_closure_tombstone_storage_bridge_v1` (Acceptance project; AWS outbox integration remains blocked)

The follow-up evidence-binding migration is applied in R42 staging only. It does not relax the synthetic-only restrictions, bypass any lifecycle receipt gate, or enable production account deletion.


## AWS tombstone storage bridge contract — Acceptance — 29 December 2026

The reviewed additive migration `r42_account_closure_tombstone_storage_bridge_v1` is applied to Acceptance project `vtxgzbpywzfsxuqrbcfn`. It adds two `SECURITY INVOKER` RPCs; both are denied to `PUBLIC`, `anon` and `authenticated`, and granted only to `service_role`. The receipt RPC accepts only a live leased tombstone outbox job and independently linked evidence that identifies AWS S3 Object Lock in `us-west-2`, the exact `staging/tombstones/` prefix, an S3 object version ID, matching AES-256-GCM key/hash metadata, verified read-back and retention through the latest inventoried backup expiry plus 30 days. JSON evidence comparisons are null-safe.

The SQL ACL/negative-path regression passed on Acceptance; the static contract checks passed 10/10. Read-only post-migration inventory reports zero closure operations, outbox rows, execution-evidence rows and sidecar rows.

**Important implementation boundary:** this contract is the Supabase evidence boundary, not yet a working AWS connector. The PR branch worker source now implements KMS-wrapped AES-256-GCM, the exact `staging/tombstones/` prefix, explicit COMPLIANCE retention, S3 VersionId capture and exact-version authenticated read-back; its synthetic security tests pass in CI. The **deployed** Lambda remains the earlier plaintext `staging/synthetic/` implementation until the reviewed IAM execution policy and private GitHub OIDC deployment role are installed and the upgrade script passes. AWS Console inspection found no Lambda Function URL, resource-based invoke policy or trigger. The GitHub Actions OIDC identity provider has been created; its branch-bound deployment role and exact role policies are not yet installed. The Supabase outbox still has no authenticated AWS invocation identity. Do not enqueue or mark tombstone work complete until deployment and the private authenticated outbox-to-Lambda path are independently verified.


### AWS IAM automation status — 29 December 2026

- Created and read back the AWS IAM OIDC provider `token.actions.githubusercontent.com` for audience `sts.amazonaws.com`.
- Verified the existing Lambda role has Lambda-only trust, no attached managed policies and exactly one inline policy `EinsteinMindsR42RecoveryWorkerS3Kms`.
- The role policy replacement and branch-bound deployment role creation were **not** applied. The IAM console JSON editor was not reliably editable through TinyFish; CloudShell repeatedly detached before command execution. No IAM policy or role (other than the OIDC provider) was changed. The existing Lambda code, S3 objects, KMS key policy, Function URL and triggers remain unchanged.


## Delayed tombstone enqueue gate — 29 December 2026

Initial request intake now creates only four evidence-gathering jobs: PayPal subscription lookup/cancellation, processor disposition, runtime-log disposition and backup inventory. It does **not** create a `tombstone_publish` job.

The separate service-role-only `enqueue_account_closure_tombstone_task_v1` RPC is the sole supported tombstone enqueue path. It requires the closure to be in `backup_expiry_pending`, an active confirmed synthetic identity, all 22 category dispositions terminal with evidence references, a complete backup inventory and inventory evidence, every snapshot expiry independently verified (or an explicit attestation that there were no pre-closure backups), and the four pre-publication assurances: primary data, provider, logs and backup expiry. It writes a hash-bound work payload containing only opaque references and disposition metadata. A repeated valid call returns the same outbox item.

The generic outbox enqueue RPC expressly rejects `tombstone_publish`, preventing callers from bypassing the evidence gate. The fifth `tombstone_replay` assurance remains a downstream completion requirement: it is not demanded before the sidecar exists. The final closure receipt still requires the existing independent sidecar/read-back and all five assurance records.

A rollback-only PostgreSQL 17 test covers premature enqueue rejection, each incomplete evidence gate, the successful idempotent enqueue, payload hash validation, the generic-path bypass rejection and service-role-only ACLs. No production schema or live account is modified by this code change.
