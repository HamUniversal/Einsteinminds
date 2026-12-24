# GEA staging provider diagnostics — 24 December 2026

## Scope and environment

This record applies only to the isolated R42 staging project `ndbqwonnbxhrcgzhnulb` and the GEA review branch. Production Supabase and the production Hostinger deployment were not changed.

## Exact-head CI evidence before the staging diagnostics deployment

Branch commit: `6e06dada81f63387743a79dbf037c7c6a16ad23b`

- PR validation [#51529151766](https://github.com/HamUniversal/Einsteinminds/actions/runs/51529151766): success. Release validation logged 112 checks passed and zero failed. Local Supabase integration passed Auth/JWT, trusted eligibility, consent withdrawal during model generation, RLS, append-only evidence, atomic RPCs, Agent HTTP integration and owner-requested learner-record deletion checks.
- Same-head push validation [#51529148198](https://github.com/HamUniversal/Einsteinminds/actions/runs/51529148198): success.
- Hosted staging smoke [#51529151838](https://github.com/HamUniversal/Einsteinminds/actions/runs/51529151838): success. Missing JWTs were rejected on the three GEA routes; an unseeded tenant received no disclosure; evidence preflight remained held without consent/eligibility; Singapore Primary 4 Mathematics, US Grade 4 Science and US Grade 2 English contexts passed; Biology was rejected with 422; synthetic Auth deletion was independently verified (404).
- The smoke was against the then-deployed staging Tutor v13. It recorded one Groq HTTP 429 and the existing 65-second cooldown/retry succeeded.

## Provider-capacity evidence

A read-only staging function-log query covering 2026-12-23 06:40 UTC through 2026-12-24 06:40 UTC returned 20 log entries with provider HTTP 429. Every entry was for staging Tutor v13 and `openai/gpt-oss-120b`. The records were logged across Supabase runtime regions. They do not establish that 20 distinct learners were affected.

The log data did not contain the response headers needed to distinguish request-rate, token-rate or daily quota exhaustion. No cause is inferred from the status code alone.

## Bounded diagnostics change deployed to staging

Staging `agent-tutor-curriculum-preview-staging` is now version 14 with `verify_jwt=true`.

Only two bundle files changed:
- `source/index.ts`
- `_shared/provider-resilience.mjs`

The entrypoint logs an allowlisted, bounded set of provider rate-limit response headers (including `retry-after` and remaining/limit/reset request and token headers) only when the provider request fails. It does not log prompt text, request bodies, provider response bodies, authorization headers or API keys. This change does not change model routing, provider selection, retry behavior, learner-visible responses or evidence behavior.

The deployment was assembled from the currently deployed v13 bundle, replacing only these two reviewed files. The other nine bundle files were preserved. Post-deployment read-back confirmed version 14, ACTIVE status, JWT verification enabled, and exact content parity for the two changed files with this branch.

The provider helper test suite passed, including tests for the header allowlist, missing/malformed responses, bounded values and the staging function-local helper.

Post-deployment hosted Tutor smoke [#51529794619](https://github.com/HamUniversal/Einsteinminds/actions/runs/51529794619) completed successfully against v14:
- All three GEA routes rejected missing JWTs (401).
- An unseeded tenant received no approved disclosure (404); evidence preflight remained held without current consent/eligibility.
- Singapore Primary 4 Mathematics, US Grade 4 Science and US Grade 2 English returned the expected curriculum contexts; unsupported Biology was rejected with 422.
- The synthetic Auth learner was deleted and Auth Admin independently confirmed 404.
- The smoke observed one Groq HTTP 429. The scripted 65-second cooldown/retry succeeded and all assertions passed.

The v14 provider-failure log captured these response headers for the 429: `retry-after=34`; request limit 100 with 97 remaining and reset `43m12s`; token limit 8000 with 1652 remaining and reset `47.61s`. These headers narrow the investigation but do not prove which provider quota rule triggered this response. Do not interpret the event as confirmed request-rate exhaustion or token-rate exhaustion without the provider's error classification and account-level limits.

## Staging data boundary after the preceding smoke

Read-only counts after the hosted smoke:
- Tenants, tenant operators, role grants and learner principals: 0.
- Learning evidence events: 18; consent events: 1; disclosure events: 0.
- Closure operations, outbox, execution evidence, completion receipts and tombstone sidecars: 0.
- Restore replay targets and restore release checks: 0.

The staging private schema remains inaccessible to `anon` and `authenticated` at the schema/table privilege level. The tombstone receipt functions remain executable only by `service_role`.

## Launch status

GEA remains **not approved for production launch**. Learner export is still incomplete and disabled; external processor/log/backup deletion adapters are not implemented; the AWS worker has no verified signed invocation bridge to Supabase; full physical-platform restore/replay remains unproven; institutional onboarding and tenant isolation are not demonstrated on hosted staging; curriculum alignment remains candidate-only and unverified; and Groq capacity still requires account-level limit verification and post-deployment observation.

No production schema, functions, secrets, learner records, provider routing or Hostinger deployment were changed by this work.
