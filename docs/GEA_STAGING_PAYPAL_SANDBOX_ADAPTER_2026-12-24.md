# GEA staging PayPal sandbox closure adapter — 24 December 2026

## Scope

This change is limited to the R42 staging project `ndbqwonnbxhrcgzhnulb` and the GEA review branch. It does not call the live PayPal API, alter production code, or promote database migrations.

## Implementation

The staging account-closure worker now includes a dedicated PayPal sandbox cancellation adapter:

- The provider hostname is fixed in code to `https://api-m.sandbox.paypal.com`; the adapter has no live-host override.
- It requires `PAYPAL_MODE=sandbox`, sandbox client credentials and the configured monthly/yearly sandbox plan ID before it makes an OAuth request.
- It accepts only a validated PayPal subscription reference, a UUID-shaped synthetic Auth user ID, and a known plan key.
- Before cancellation, it reads the subscription from PayPal sandbox and verifies the provider `custom_id` equals the synthetic Auth user ID and the remote `plan_id` equals the configured sandbox plan.
- It cancels only supported active/pending/suspended/payment-failed states. Already-cancelled or expired subscriptions are treated as read-only verified no-ops.
- It performs a second provider read and only reports success when the remote state is `CANCELLED`.
- It records only SHA-256 references for subscription and plan identifiers; raw PayPal IDs and Auth user IDs are not added to execution evidence.
- Missing sandbox settings, network/provider errors, ownership/plan mismatch and uncertain post-cancel status remain retryable; none can complete the PayPal disposition.

## Test evidence

Exact-head PR validation [#51536272053](https://github.com/HamUniversal/Einsteinminds/actions/runs/51536272053) and same-head push validation [#51536263197](https://github.com/HamUniversal/Einsteinminds/actions/runs/51536263197) both completed successfully: **102 steps passed, zero failed**.

The validator includes:
- 8 focused adapter tests for sandbox-only mode, required credentials/plan, owner and plan matching, verified cancellation readback, idempotent already-cancelled handling, unrecognized status and invalid subscription references.
- 5 worker integration tests for no-call behavior outside sandbox mode, verified disposition completion, foreign-owner rejection, already-cancelled handling and unresolved post-cancel status.
- 9 learner-export security tests for owner scoping, minimized fields, contribution child scope, partial-page discard, checksum tampering, default-off behavior, production URL denial, Auth-before-service-role ordering and read-only preview behavior.

## Staging deployment

The staging Edge Function `account-closure-outbox-worker-staging` is active at version 4 with JWT verification enabled. A post-deployment read-back confirmed its three deployed files exactly match the reviewed branch:
- `index.ts`
- `_shared/account-closure-outbox-worker.mjs`
- `_shared/paypal-sandbox-cancellation.mjs`

The deployed change did not alter the worker's service-role authorization requirement or staging-only project guard.

## What has not been claimed

The mock-provider integration tests prove the adapter's guardrails and state machine, but **do not prove a live PayPal sandbox cancellation against a real synthetic sandbox subscription**. No sandbox subscription was created or cancelled during this work. Sandbox credentials were not displayed or copied into chat, and no actual provider call was made.

The closure workflow also remains incomplete beyond PayPal. Processor deletion, log deletion, backup inventory, AWS tombstone publication and the verified Supabase-to-AWS invocation bridge are still outstanding. Full platform restore evidence, institutional tenant onboarding/isolation, and complete learner export remain outstanding. Learner export continues to return `deployable:false` and an `incomplete` archive by design.

## Related hosted Tutor staging validation

Hosted staging smoke [#51536271963](https://github.com/HamUniversal/Einsteinminds/actions/runs/51536271963) completed successfully: missing learner JWTs were rejected, the unseeded tenant disclosure remained denied, evidence preflight remained held without consent/eligibility, the three supported curriculum contexts passed, unsupported Biology was rejected, and synthetic Auth cleanup was verified as 404.

Production remains unchanged. PR #177 remains draft-only and unmerged.
