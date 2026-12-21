# R42 staging account-closure outbox executor v1

**Status:** staging-only implementation; synthetic identities only.  
**Target project:** \`ndbqwonnbxhrcgzhnulb\`.  
**Production:** not deployed; no production accounts or services are modified.

## Execution model

1. The authenticated request endpoint verifies the caller against Supabase Auth and accepts only confirmed addresses ending in \`@example.invalid\`.
2. It persists the closure request using \`create_account_closure_request_v1\`.
3. It invokes \`account-closure-outbox-worker-staging\` server-to-server using the staging service-role client. The worker requires the exact service-role bearer value, re-checks the staging project ref and re-verifies the synthetic Auth user.
4. \`enqueue_account_closure_workflow_v1\` creates five deterministic work items and immutable \`wrk_\` payload records. Enqueue is idempotent.
5. \`claim_account_closure_outbox_v1\` leases one item using the existing row-lock / \`SKIP LOCKED\` mechanism. Each settlement checks the worker identity, lease expiry and optimistic version.
6. Every execution attempt records a bounded JSON evidence body and SHA-256 digest in \`account_closure_execution_evidence\`. Unsupported operations are marked retryable with normalized error codes; no provider deletion is inferred.
7. A \`paypal_subscription_cancel\` task is marked \`not_applicable\` only after the staging database lookup succeeds and returns no subscription rows for that synthetic Auth user. If any row exists, this build does not call PayPal; it leaves a retryable blocker.
8. Provider, runtime-log, backup-inventory and tombstone jobs remain retryable until their respective authenticated adapters and independent receipts are configured.
9. After the existing lifecycle gates create a hash-bound closure receipt and the subject reference is detached, \`prepare_account_auth_deletion_v1\` creates/returns a crash-safe deletion target. \`enqueue_account_auth_deletion_task_v1\` then adds an \`auth_identity_delete\` job.
10. The worker calls the Supabase Auth Admin \`deleteUser\` API only for that prepared synthetic target, verifies that \`getUserById\` no longer returns the user, then records the deletion evidence and clears the raw Auth UUID from the target record. Retrying after a crash is idempotent: the target retains only the hash after successful attestation.

## Fail-closed rules

- The worker rejects requests for any project other than \`ndbqwonnbxhrcgzhnulb\`.
- Browser roles cannot execute queue, evidence, or deletion RPCs. New private tables have RLS enabled and grants only for \`service_role\`.
- Neither the request endpoint nor worker accepts caller-supplied Auth UUIDs, subject references, or closure IDs other than a validated closure reference.
- A user without the reserved synthetic domain is rejected before enqueue.
- Auth hard deletion is not available until \`closed_with_receipt\`, an existing completion receipt, and subject-reference detachment have all been independently checked.
- A missing provider adapter becomes a retryable failure. It is never represented as a provider deletion receipt.
- The worker does not claim global session revocation or activity freeze. Existing access-token JWTs may remain valid until expiry; this endpoint does not by itself install application-wide authorization denial.

## Current unimplemented adapters and release gates

The staging worker deliberately does not yet call PayPal when a subscription exists, Groq/other AI processors, Cloudflare/host log sinks, Supabase/Hostinger backup inventory, or AWS/other immutable tombstone storage. These tasks stay blocked/retryable until their credentials, exact environment routing, scoped deletion operations and independently verifiable receipts are integrated.

The existing full lifecycle still requires the learner export and all 22 category dispositions, five cross-system assurance records, backup inventory/expiry evidence and independently read-back-verified encrypted tombstone sidecar before a closure receipt can be issued. Therefore the code is not an authorization to delete real learner accounts and does not make account deletion production-ready.

## Retry behavior

The request endpoint starts one bounded worker drain after a successful request. A repeated idempotent request can kick the worker again. Queue rows retain their lease, attempts, next-attempt time and normalized last-error code. This branch does not install an unattended scheduled retry trigger; scheduled execution requires an approved secret-management and scheduler configuration.

## Test coverage

- Synthetic HTTP adapter tests: service-role-only access, staging-project guard, synthetic identity verification, idempotent queue start, separate lease ownership, retry scheduling and post-receipt Auth deletion verification.
- Transactional PostgreSQL tests: synthetic Auth fixtures, deterministic five-job enqueue, immutable payload-hash verification, independent closure-scoped leases, wrong-owner settlement denial, retry scheduling, payload-to-task binding, unleased evidence rejection, false/missing evidence rejection, hash/subject mismatch rejection, idempotent Auth-deletion attestation across a fresh lease/actor after a simulated settlement crash, and rollback of all fixtures.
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

The follow-up evidence-binding migration is applied in R42 staging only. It does not relax the synthetic-only restrictions, bypass any lifecycle receipt gate, or enable production account deletion.
