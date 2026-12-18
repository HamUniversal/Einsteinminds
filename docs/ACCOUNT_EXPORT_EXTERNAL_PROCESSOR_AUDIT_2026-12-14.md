# Account Export External AI Processor Audit — 14 December 2026

**Status:** Read-only source/deployment/policy evidence. No production routing, secrets, provider flags, data or deployments were changed.  
**Archive effect:** External AI processor copies remain `external_unavailable`; this audit does not certify provider-held data as exported or deleted.

## 1. Production deployment evidence

Read-only inspection of the production Supabase project `fxxjainrhtdezyzbqynn` confirmed:

| Function | Version | Status | Supabase JWT verification | Deployed bundle SHA-256 |
|---|---:|---|---|---|
| `agent` | 86 | ACTIVE | Enabled | `5cd2b1f350c38b969393e63a0e08093ef5d189c62b2610f72e153cb60120d63c` |
| `agent-tutor-preview` | 74 | ACTIVE | Enabled | `5cd2b1f350c38b969393e63a0e08093ef5d189c62b2610f72e153cb60120d63c` |

The deployed `agent` source was read back and compared byte-for-byte with the tracked `supabase/functions/agent/index.ts` in the repository. Both deployed functions expose the same bundle SHA-256; the tracked source blob is `2a022642ff8537897392752165eb87ce9a8683ea`. This establishes source identity for the inspected deployment, not the current values of its secrets.

## 2. Data potentially sent to external inference providers

The inspected production source builds one OpenAI-compatible `messages` array containing:

- system instructions and Tutor/Ask runtime context;
- bounded prior conversation history (the general path allows up to 14 messages and up to 2,500 characters per message; some modes use lower limits);
- the current prompt (up to 6,000 characters);
- optional extracted document context (up to 28,000 characters);
- Tutor lesson state, bounded mastery context, and curated resource/provider-reference context.

### Primary Groq-compatible route

The source reads `LLM_BASE_URL`, defaulting to `https://api.groq.com/openai/v1`, and accepts `GROQ_API_KEY` or `LLM_API_KEY`. In the normal inference path, source validation checks for HTTPS (with a narrowly gated local CI mock exception) but does not enforce a provider hostname allowlist. The actual production `LLM_BASE_URL` and credential values were not inspected. This leaves the real processor destination unconfirmed and is an outstanding security/configuration gate.

### Optional Cloudflare Workers AI route

The optional adapter calls:

`https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1/chat/completions`

Its source requires server-side enablement, a valid account/token/model configuration, a Workers Free-plan operator attestation and eligibility checks for the request type. A separate administrator-only pilot/benchmark path exists. Normal eligible-task failures can fall back to the primary Groq-compatible route, so the same request content may be sent to the fallback provider after a Cloudflare attempt. Current enablement flags, account ID and API token values were not inspected.

## 3. Source logging review

Static inspection found normal request diagnostics focused on request IDs, provider/model labels, status/reason codes, quota/assessment lifecycle outcomes and bounded error strings. The normal request path does not directly log the assembled `messages` array or raw extracted document context in the inspected source. The administrator GPU comparison uses fixed synthetic tasks and records provider mappings/statistics.

This is source-level evidence only. Production Supabase runtime logs, third-party provider logs, external telemetry sinks and any separately configured AI gateway/application logging were not inspected. Therefore the audit does not claim that no prompt content exists in any operational log.

## 4. Public provider policy snapshot

Public documents checked on 14 December 2026:

**Groq**

- [Your Data in GroqCloud](https://console.groq.com/docs/your-data) says ordinary inference inputs/outputs are not retained by default, but reliability/abuse troubleshooting may temporarily log inputs/outputs for up to 30 days unless Zero Data Retention (ZDR) applies. ZDR is available as an organization control; this project's setting was not verified.
- [Groq Customer Data Processing Addendum](https://console.groq.com/docs/legal/customer-data-processing-addendum), effective 15 October 2025, describes assistance for data-subject requests and permits a deletion request around termination with a maximum period of 180 days, subject to legal-retention and archived-backup exceptions. Whether this customer accepted the DPA or has a separate agreement is not verified.

**Cloudflare Workers AI**

- [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/), updated 16 October 2026, says standard stateless inference content is not retained after processing/delivery and Customer Content is not used to train models. The policy describes exceptions for legal/security obligations and features that store content (for example, storage services, AI Gateway logging/caching, application logs or stateful/batch features). The inspected code uses a direct Workers AI inference endpoint; account-side storage/logging settings and all other sinks were not inspected.
- [Cloudflare Customer Data Processing Addendum](https://www.cloudflare.com/cloudflare-customer-dpa/), version 6.4 effective 3 April 2026, applies when incorporated into the customer's agreement. This account's agreement/DPA acceptance was not verified.

Public policies describe provider commitments and available controls; they do not establish which settings, plan, contract or retention exceptions apply to this production account.

## 5. Required release controls

1. Read and validate the production `LLM_BASE_URL` without exposing credential values; enforce a source-level allowlist of approved provider hosts in the normal inference path.
2. Verify the Groq organization ZDR setting and the agreement/DPA that actually governs this account.
3. Verify Cloudflare plan, agreement/DPA applicability, Workers AI feature path, and whether any stateful storage, AI Gateway logging/caching or application logging is enabled.
4. Inspect account-scoped operational logs and any external telemetry sinks under an approved read-only audit, checking whether prompt or document content is present.
5. Define a provider-specific access, export and deletion process and retain evidence of completion before making any processor-held data portability/deletion claim.

**Conclusion:** the production Agent deployment is source-tracked and its two inference destinations are identifiable at the code level, but the primary endpoint remains configurable to any HTTPS host and the account-specific provider settings/contracts are unverified. This processor category must remain `external_unavailable` and the account archive must remain `incomplete`.


## 6. Follow-on candidate hardening — 15 December 2026

A subsequent architecture-only change adds a shared primary-provider URL guard in `supabase/functions/_shared/ai-provider-url.mjs`, wired into both tracked Agent entrypoints (`agent/index.ts` and `agent-tutor-preview/index.ts`):

- The production primary inference route is restricted to HTTPS `api.groq.com/openai/v1`.
- Lookalike/custom hosts, HTTP, URL credentials, non-default ports, query strings, fragments and unexpected base paths are rejected.
- Provider `fetch` calls use `redirect: "error"`, so a provider redirect cannot move prompt content to a different host.
- The only local HTTP exception is the exact internal CI endpoint `http://kong:8000/functions/v1/mock-openai`, and only when `ALLOW_LOCAL_LLM_BASE_URL=true`.
- The same validation is used for provider health checks and the administrator-only Groq benchmark baseline.

**Deployment status:** this is an unreleased architecture candidate, not a production fix yet. Production remains on the previously inspected `agent` v86 / `agent-tutor-preview` v74 bundles, which still lack the source-enforced host allowlist. The production `LLM_BASE_URL` value was not inspected. Do not deploy the new guard until the current configured host is verified without exposing credentials. If it is not `api.groq.com`, stop and separately review a provider-specific adapter rather than allowing arbitrary HTTPS hosts.

CI includes direct allowlist tests for lookalike domains, ports, credentials, query/fragment injection, redirect policy and the exact opt-in local mock exception. A dedicated `scripts/test-ai-provider-wiring.mjs` regression now checks every Agent fetch path individually: model discovery, health probe, normal Groq inference, optional Cloudflare inference, and the administrator GPU pilot/R2 paths, as well as admin gating and byte-identical Agent entrypoints. No live model request or production secret/routing change is made by those tests.


## 7. Safe live-host verification path — 15 December 2026

The candidate now extends the existing Agent `action: "health"` response with a sanitized `provider_host` field. It is evaluated only after the shared server-trusted administrator gate. It returns the parsed hostname only—even when the endpoint is rejected—and never returns URL credentials, custom port, path, query or fragment. A rejected URL is not contacted. The Ask provider-status UI displays that hostname next to the health result.

This provides an operator-visible, read-only way to verify the configured destination after the candidate is deployed, without reading or displaying Edge Function secrets. Ordinary users continue to receive the existing administrator-required response and do not receive the hostname. It does not itself inspect current production configuration; the production functions remain on their previously verified v86/v74 bundles until a separately approved rollout.

## Supabase function inventory re-check — 15 December 2026

A fresh read-only inventory confirmed the deployed function versions and JWT settings:

| Project | Function | Version | Status | JWT verification | Deployed source hash |
|---|---|---:|---|---|---|
| Production | `agent` | 86 | ACTIVE | true | `5cd2b1f350c38b969393e63a0e08093ef5d189c62b2610f72e153cb60120d63c` |
| Production | `agent-tutor-preview` | 74 | ACTIVE | true | `5cd2b1f350c38b969393e63a0e08093ef5d189c62b2610f72e153cb60120d63c` |
| R42 staging | `agent` | 33 | ACTIVE | true | `62f1b7f8085348e6bbd9063388dd522bc19ad7c7fbcb76a317740f4520c8093c` |
| R42 staging | `agent-tutor-preview` | 28 | ACTIVE | true | `62f1b7f8085348e6bbd9063388dd522bc19ad7c7fbcb76a317740f4520c8093c` |

The deployed R42 Agent sources were retrieved read-only and confirmed to predate the shared provider URL guard. They validate only that the configured primary URL uses HTTPS (apart from the exact local CI mock exception) and do not enforce the new exact-host/path allowlist. The two R42 functions share the same deployed source hash. The production inventory likewise remains on the previously audited v86/v74 source hash. JWT verification is enabled on all four functions.

No function was deployed or changed during this inventory check. No `LLM_BASE_URL` value, API key, or other Edge Function secret was read. The exact provider destination therefore remains unverified in both projects. The guarded candidate is present only in the architecture branch. Its administrator-only health response reports a hostname without URL credentials, custom port, path, query, or fragment; an unsupported host is rejected before model discovery or inference. A staging canary should use that diagnostic under an authenticated administrator session and have a rollback path ready, because a non-Groq configured host will intentionally leave the new candidate fail-closed. Do not promote to production until the hostname and provider compatibility are verified.

## 8. Additive staging-only provider-host diagnostic — 15 December 2026

A separate Edge Function, `provider-host-diagnostic`, was deployed to isolated R42 staging as version 1. It is deliberately separate from `agent` and `agent-tutor-preview`, so the hostname can be inspected without replacing or interrupting the existing Tutor inference functions.

- Project: `Einsteinminds-R42-Staging` (`ndbqwonnbxhrcgzhnulb`)
- Function: `provider-host-diagnostic` v1, ACTIVE
- Supabase gateway JWT verification: enabled (`verify_jwt: true`)
- Deployed source hash: `ed2f8de48360314b88c638caad4db828c032664a108b8dc7849a34e014af4dfc`
- Authentication: validates the caller with Supabase Auth, then uses the same server-trusted `isTrustedAdmin` policy as Agent.
- Response: only `provider_host` and `allowlist_approved`; responses are `no-store`.
- It does not read Groq/LLM/Cloudflare credentials, make any provider request, or return the raw URL, path, port, query, fragment or user-info.
- No production function was deployed or modified.

Post-deployment inventory confirmed that R42 staging `agent` v33, `agent-tutor-preview` v28 and `account-export-preview` v2 remain unchanged, ACTIVE and JWT-protected. The new diagnostic function is additive.

### Run the diagnostic from the signed-in R42 staging app

Open the existing R42 staging app, sign in with an account authorized as a server-trusted administrator, and run this in the browser developer console:

```js
(async () => {
  const getSupabase = window.emGetSupabase;
  if (typeof getSupabase !== "function") {
    throw new Error("Open the R42 staging app home page and reload it before running this diagnostic.");
  }
  const client = await getSupabase();
  const projectUrl = (client.supabaseUrl || "").replace(/\/+$/, "");
  if (projectUrl !== "https://ndbqwonnbxhrcgzhnulb.supabase.co") {
    throw new Error("Wrong project. Open the isolated R42 staging app, not production.");
  }
  const { data, error } = await client.functions.invoke("provider-host-diagnostic", { body: {} });
  if (error) throw error;
  console.log({
    project: "R42 staging",
    provider_host: data?.provider_host,
    allowlist_approved: data?.allowlist_approved,
  });
})();
```

Only share the two returned fields. Do not copy or share access tokens, request headers, the full URL, or any secret. A `403` means the signed-in account did not satisfy the shared administrator gate; it is not permission to weaken the diagnostic authorization.

This confirms the effective primary provider hostname against the source allowlist, but does not independently prove API-key validity or provider connectivity. After the hostname is confirmed, the next separate staging canary must exercise the Agent's existing administrator-only health action and a controlled inference request. If the hostname is not the approved Groq endpoint, stop; do not loosen the allowlist.

The complete CI workflow for the documentation-inclusive head `f33bbfce1ff8e9fd5588d30925eaa90ba12a4e41` also completed successfully: **79/79 steps passed, zero failures** (run 49360217701). This includes the repeated diagnostic helper tests, Edge Function type-check and static authorization/data-boundary checks.

## 9. Current production rollout verification — 15 December 2026

This section supersedes the earlier production deployment-status statements and inventory rows in this document. It records a later read-only verification; the historical sections above are retained to preserve the audit trail.

### Live Supabase functions and source identity

A fresh read-only inventory of production project `fxxjainrhtdezyzbqynn` confirmed:

| Function | Current version | Status | Supabase JWT verification | Deployed bundle SHA-256 |
|---|---:|---|---|---|
| `agent` | 89 | ACTIVE | Enabled | `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15` |
| `agent-tutor-preview` | 77 | ACTIVE | Enabled | `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15` |

Both deployed `source/index.ts` files were retrieved and compared byte-for-byte with their respective files on GitHub `main` at commit `bbeb765bef6501540a88cd3c6662243832803a24`. Each deployed entrypoint was 373,937 characters; the two deployed entrypoints were also identical to each other. The deployed Agent source includes the shared primary-provider URL guard and the sanitized administrator-only provider-host diagnostic. Static inspection of the deployed Agent entrypoint found seven `redirect: "error"` settings across provider fetch paths.

The guard restricts the primary production provider to HTTPS `api.groq.com/openai/v1`; it rejects unsupported hosts, credentials, non-default ports, query/fragment components and unexpected paths. Provider redirects are rejected rather than followed. The only HTTP exception remains the exact internal CI mock endpoint with explicit CI-only opt-in.

### Operator-observed live smoke test

The operator reported that the live application's AI connection check returned `api.groq.com` and stated that the server verified the connection. The operator then sent a live prompt and received a reply. This is useful host/connectivity and end-to-end smoke-test evidence. It is not a substitute for a complete route matrix, provider contract review, retention-setting verification or operational-log audit.

No API key, raw provider URL, secret, token or provider credential was read or recorded for this check.

### Remaining evidence gates

The following remain open and must not be inferred from source parity or a successful prompt:

1. Confirm the Groq organization's actual Zero Data Retention (ZDR) setting and the DPA/agreement that governs this account.
2. Verify whether the optional Cloudflare Workers AI route is enabled in production, which account/plan and agreement apply, and whether any AI Gateway logging, caching, stateful storage or additional telemetry sinks are enabled.
3. Review production operational logs and external telemetry sinks under an approved read-only audit to determine whether prompts, document context or other learner content are captured.
4. Define and evidence provider-specific access, export and deletion procedures before making any provider-held data portability or deletion claim.

**Current conclusion:** the live production Agent and Tutor-preview now run the guarded, source-matched implementation, and the operator has reported a successful live AI round trip. The account-specific provider retention, contract and logging evidence is still incomplete. Keep external processor copies `external_unavailable` and the account archive `incomplete`; do not claim provider-side export/deletion, change retention, or execute account closure based on this verification.

## 10. Current R42 staging function inventory — 15 December 2026

A fresh read-only inventory of the isolated R42 staging project `ndbqwonnbxhrcgzhnulb` confirmed:

| Function | Version | Status | Gateway JWT | Deployed SHA-256 |
|---|---:|---|---|---|
| `agent` | 38 | ACTIVE | Enabled | `12f02935db5c30c382e93f7ad4bace710475445cf810670defd58e66fee85b50` |
| `agent-tutor-preview` | 33 | ACTIVE | Enabled | `12f02935db5c30c382e93f7ad4bace710475445cf810670defd58e66fee85b50` |
| `account-export-preview` | 3 | ACTIVE | Enabled | `97ad4d493c2734ff35dd052f89653b4e3a411fd78bce8819ff9531c37d98016b` |
| `provider-host-diagnostic` | 1 | ACTIVE | Enabled | `ed2f8de48360314b88c638caad4db828c032664a108b8dc7849a34e014af4dfc` |

The deployed `account-export-preview` v3 contains six files. All six were compared byte-for-byte with the tracked architecture-branch sources: the function entrypoint, preview handler, export orchestrator, export core, workspace schema v1 and Postgres source map. All six comparisons matched exactly.

The v3 handler remains fail-closed in source: it returns `404` unless `ACCOUNT_EXPORT_PREVIEW_ENABLED` is exactly `"true"`, and it also requires the exact isolated R42 staging project reference (with a separate local-CI exception). The runtime value of that flag was **not** read in this check. No inference function, secret, database schema, table data or learner record was modified.

This inventory verifies the staging backend functions only. It does not establish that the R42 staging browser app or page route opens successfully; the operator previously reported that the staging app did not open, and that UI issue is not resolved by this backend inventory.

## 11. Current public AI-provider policy re-check — 15 December 2026

This is a public-document snapshot only. It does not establish which account settings, subscriptions or agreements apply to Einstein Minds.

### GroqCloud

- Groq's current [Your Data in GroqCloud](https://console.groq.com/docs/your-data) page says inference inputs and outputs are not retained by default, but customer content may be retained for platform reliability or abuse/security purposes. It describes retention for up to 30 days in those circumstances unless Zero Data Retention (ZDR) is enabled or an agreement with Groq prohibits that access/storage.
- Groq's current [Trust Center FAQ](https://trust.groq.com/faq) states that inputs and outputs may be stored for 30 days unless ZDR is enabled, a stated country exception applies, or a customer agreement prohibits the relevant access/storage. It confirms that ZDR can be enabled in the console and that Global ZDR prevents customer-data retention across GroqCloud. Some features that depend on stored data are incompatible with global ZDR.
- The [Groq Customer Data Processing Addendum](https://console.groq.com/docs/legal/customer-data-processing-addendum) is marked effective 15 October 2025 and is incorporated into the Groq Services Agreement. It provides for a customer request to delete personal data at or around termination, as soon as reasonably practicable and within a maximum of 180 days, subject to legal-retention and archived-backup exceptions.

**Einstein Minds account evidence remains outstanding:** the current Groq organization ZDR setting, per-feature retention controls, applicable Services Agreement/DPA acceptance and any negotiated exception have not been inspected. Do not infer ZDR is enabled or that the DPA applies merely because the public documents exist.

### Cloudflare Workers AI

- Cloudflare's [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) page (last updated 16 October 2026) says standard inference that does not invoke a stateful feature is processed only as long as needed to provide the service; inputs/outputs are not retained after they are no longer needed to process the request and deliver the response. Cloudflare states that Workers AI Customer Content is not used to train AI models.
- The same policy identifies storage exceptions where Customer Content is retained through Cloudflare storage products, AI Gateway logging or caching, application logs, asynchronous/batch operations, uploaded files/adapters or other stateful features. Operational metadata may be retained separately.
- The [Cloudflare Data Processing Addendum](https://www.cloudflare.com/cloudflare-customer-dpa/) is version 6.4, effective 3 April 2026 as a public document. It forms part of the customer's Enterprise or Self-Serve Subscription Agreement (or other written/electronic agreement), and becomes effective when the customer signs or otherwise agrees to it.

**Einstein Minds account evidence remains outstanding:** whether the optional Workers AI route is enabled or used in production, the Cloudflare account/plan, any AI Gateway logging/caching or storage features, the applicable agreement/DPA and acceptance date, model-specific third-party terms and account-level log settings have not been verified.


### Production source-level Cloudflare routing gates

A fresh static review of the deployed production Agent v89 source and the tracked `_shared/einstein-gpu.mjs` helper establishes the route conditions, without revealing configuration values:

- The learner-facing Cloudflare route requires `EINSTEIN_GPU_ENABLED=true`, `EINSTEIN_GPU_FREE_PLAN_CONFIRMED=true`, `EINSTEIN_GPU_BENCHMARK_APPROVED=true`, a syntactically valid Cloudflare account ID, a non-empty `CLOUDFLARE_AI_API_TOKEN`, and an allowlisted `EINSTEIN_GPU_MODEL`.
- The Free-plan check is explicitly a **server-side operator attestation**, not a remote Cloudflare billing-plan verification. The source comment says not to set it for a paid Workers account.
- When configured, normal learner traffic uses Cloudflare only for selected `mode === "teach"` requests classified as deep Tutor tasks, structured Tutor tasks, or worked-solution response style. Other requests use Groq.
- If a normal Cloudflare request fails or returns a non-success HTTP response, the source falls back to Groq. Therefore eligible request content could be sent first to Cloudflare and then to Groq.
- The separate GPU pilot/paired benchmark path is administrator-gated and uses fixed synthetic tasks; it does not consume learner quota or save persistent learner records.

The actual values of these flags, account ID, token, model and operator attestation have **not** been inspected. The existence of a source branch does not prove that the route is enabled or used. Keep route usage status unverified until a sanitized authorized runtime diagnostic or owner-provided account evidence confirms it. Do not enable the route merely because the attestation input exists.

### Effect on the account-closure architecture

The public-policy descriptions above refine the evidence questions; they do not close them. Keep each provider as an independently tracked processor until live route/configuration, agreement acceptance, retention controls, logging/storage sinks and disposition evidence are confirmed. Preserve `external_unavailable` for provider-held copies and keep the account archive `incomplete`. No provider deletion request or account setting change was made.

## 12. R42 staging Agent/Tutor source provenance reconciliation — 15 December 2026

Read-only R42 staging inventory confirmed `agent` v38 and `agent-tutor-preview` v33 are both ACTIVE with gateway JWT verification enabled and share deployed bundle SHA-256 `12f02935db5c30c382e93f7ad4bace710475445cf810670defd58e66fee85b50`. Their six deployed files are byte-for-byte identical to each other.

The deployed staging `source/index.ts` is 343,199 characters. It is not byte-identical to the current architecture/production `main` entrypoint (374,700 characters) or the checked R42 feature branch entrypoint (321,835 characters); sampled staging R43–R49, R52, security and reliability branches were also not exact matches. The deployed staging `_shared/learning-evidence.js` is 23,868 characters compared with the current tracked architecture helper at 23,936 characters.

One concrete helper difference: deployed staging `LEARNING_EVENT_COLUMNS` does not select `consent_event_id`, while the tracked helper does. Both helpers construct server-verified evidence events with a consent ID. The deployed staging Agent verifies current consent and binds its assessment sessions to that consent event, but the effect of the missing projection field on consent-scoped history aggregation has not yet been established.

This is tracked as [issue #139](https://github.com/HamUniversal/Einsteinminds/issues/139). It is a source-provenance and potential staging-hardening gap, **not evidence of a confirmed learner-data leak**. The exact deployed staging source should be recovered or archived before any staging remediation; changes should then be tested on an isolated branch for cross-consent isolation and projection correctness.

No staging or production functions, secrets, tables, rows or learner records were changed during this audit.

### Preserved R42 staging deployment source snapshot

On 15 December 2026, the six deployed staging Agent v38 files were archived at `supabase/releases/r42-staging-2026-12-15/agent/` on this architecture branch. The snapshot was re-fetched from GitHub and each file was compared byte-for-byte with the live staging Agent v38 source; all six matched. Since the Tutor-preview v33 deployment had the same bundle hash and all six corresponding files were byte-identical to the Agent v38 files, this snapshot also captures the common source content used by both deployed functions.

- Snapshot commit: `98189792e433b07b06a33acebea95fc0c6b8b51d`
- Snapshot total: 391,647 characters across six source files.
- Deployment bundle SHA-256: `12f02935db5c30c382e93f7ad4bace710475445cf810670defd58e66fee85b50`
- No likely hard-coded Groq/API-key or JWT-shaped credential strings were detected by a limited pattern scan; this does not replace a full secret scanner.

This is a preserved deployment snapshot, **not proof of the original Git commit**. The original commit mapping is still outstanding. The archive is not a deployment candidate and must not replace the current production Agent source.

### Projection-path impact of the helper difference — 15 December 2026

A follow-up read-only inspection resolved the projection-path question:

- R42 staging `learning-record` is ACTIVE as **v18**, with Supabase gateway JWT verification enabled. Its deployed `_shared/learning-evidence.js` is 23,936 characters and was compared byte-for-byte with the architecture branch helper; it matches exactly, including `consent_event_id` in `LEARNING_EVENT_COLUMNS`.
- The deployed `learning-record` v18 entrypoint calls `fetchProjectionHistory(db, user.id)`, so the active cross-thread projection read path uses the consent-aware shared helper.
- The staging Agent v38 entrypoint has no references to `fetchProjectionHistory`, `projectConcepts` or `learning_evidence_events`, and does not call `buildServerVerifiedTutorEvidenceEvent`. Its older helper copy therefore does not drive the active staging projection endpoint.

**Updated assessment:** the missing `consent_event_id` column in the Agent v38 helper copy is a bundle/source-drift and unused-helper consistency discrepancy. It is **not evidence of an active projection defect or learner-data leak** on the inspected staging read path. Keep issue #139 open for original source-commit recovery and a decision on whether to remove/synchronize the unused helper surface through a separately reviewed change.

### Staging learning-record v18 deletion CORS discrepancy

The deployed R42 staging `learning-record` v18 entrypoint was preserved at `supabase/releases/r42-staging-2026-12-15/learning-record/index.ts`. Its only source-line difference from the tracked architecture entrypoint is the CORS allow-header list:

- Deployed v18: `authorization, x-client-info, apikey, content-type`
- Tracked source: `authorization, x-client-info, apikey, content-type, idempotency-key`

The deployed endpoint exposes `delete_record` and requires a UUID `Idempotency-Key` header. Since the browser app is cross-origin to the Supabase Edge Function, a browser request using that header will be stopped at CORS preflight until the deployed allowlist includes it. No current learner-facing call site was found in the repository search, so this is a staging readiness blocker for browser-based deletion acceptance, not evidence that a live client is presently invoking the route.

Tracked separately in [issue #141](https://github.com/HamUniversal/Einsteinminds/issues/141). Do not invoke the destructive route for real learner data. Validate the preflight and deletion semantics only with synthetic disposable staging accounts after the source has been reviewed and a staging deployment is approved.

### Production deployment boundary for R42 learning-record

A fresh production Supabase Edge Function inventory confirms that neither `learning-record` nor `learning-record-consent` is currently deployed in production. Production has the Agent v89 and Tutor-preview v77 functions; those remain byte-identical and JWT-protected. Therefore the v18 deletion CORS discrepancy described above is confined to the isolated R42 staging project. It is not a production learner-record deletion endpoint or a current production deletion path.


### Production source-parity and runtime recheck — 16 December 2026

A read-only recheck was completed against production project `fxxjainrhtdezyzbqynn` and the current GitHub `main` source. The production and isolated R42 staging Supabase projects both reported `ACTIVE_HEALTHY`.

- Production `agent` v89 and `agent-tutor-preview` v77 are ACTIVE with gateway JWT verification enabled. Their deployed entrypoint contents are identical to each other and byte-for-byte match the corresponding current `main` source files. Both deployed bundle fingerprints are `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15`.
- Production `provider-introduction` v34 is ACTIVE with gateway JWT verification enabled. Its deployed `index.ts` is byte-for-byte identical to `main` at 9,678 characters; deployed bundle SHA-256: `21d42096b6b766bc582856e8844782e9e4aaa4b1c6c7c8ec3ff07477f808ff5a`. The deployed source includes the 8.5-second abort deadline across full response-body consumption. This supersedes the earlier v33 inventory entry for current deployment status; the v33 historical snapshot remains useful provenance.
- Production `resource-search` remains ACTIVE at v43 with gateway JWT verification disabled and deployed SHA-256 `c4ca1479dd25ae0f4501cf7a28ae745c4ce003c50c4c35ec97efc10aaf5caf42`. Its deployed source remains non-identical to the currently tracked candidate; that source-baseline difference is documented separately in PR #115. No replacement or redeployment was made.

The production function invocation logs for the preceding 24-hour window showed no 5xx responses and no `function_logs` entries at error, warn or warning level. The observed `resource-search` requests included 12 successful POST responses, 35 successful OPTIONS preflights, and 43 OPTIONS preflights rejected with 403. The function's 403 branch is its origin allowlist check; the live apex and `www` domains are explicitly allowlisted. The rejected request Origin values are not present in the available log fields, so their callers cannot be attributed. These events are not evidence of failed live-app POST searches, and the allowlist was not broadened.

The latest `main` release validation for commit `d9ceff6e5e5ed3230f8700819781984bee4c1d59` completed successfully (workflow run [49601455518](https://github.com/HamUniversal/Einsteinminds/actions/runs/49601455518)). The current architecture PR #116 head `21d279b8e0f47acd740efa13027041e03477a4d5` also passed its exact-head validation: 79/79 steps, zero failures (run [49586915121](https://github.com/HamUniversal/Einsteinminds/actions/runs/49586915121)).

This was a read-only production/staging verification plus a documentation update. No hosted function, secret, database schema, row, learner record, runtime feature flag, or deployment was changed. The account-lifecycle owner decisions and external-provider/backup evidence gates documented above remain open; this operational check does not resolve or waive them.


### Owner-approved processor, telemetry and recovery policy recheck — 16 December 2026

The account owner approved the lifecycle policy baseline on 16 December 2026. This approval sets internal policy requirements; it does not accept an external contract on the account owner's behalf, change provider settings, or prove provider-side deletion.

#### Production inference route and source parity

Production `agent` v89 and `agent-tutor-preview` v77 are ACTIVE with Supabase gateway JWT verification enabled. Their deployed entrypoints were byte-for-byte identical to one another and to the current GitHub `main` source. Both report deployed bundle SHA-256 `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15`.

The production source uses the Groq-compatible OpenAI chat-completions route by default, with the endpoint override read from server-side `LLM_BASE_URL` and credentials from server-side Groq/LLM key names. Production secret values and the active override value were not read. The optional Cloudflare Workers AI route is present behind server-side flags; the flag values and account activation state were not inspected. No provider secret was exposed or changed.

#### Groq public policy and unresolved account controls

Groq's public [Your Data in GroqCloud](https://console.groq.com/docs/your-data) documentation describes default inference input/output handling that may retain data for reliability and abuse monitoring for up to 30 days unless Global Zero Data Retention (ZDR) is enabled. Global ZDR is a provider-side account control; the connected Groq account's setting was not inspected. The owner's approved internal requirement is to enable Global ZDR for learner inference and avoid batch/file persistence, fine-tuning and LoRA for learner content.

Groq publishes a [Customer Data Processing Addendum](https://console.groq.com/docs/legal/customer-data-processing-addendum), effective 15 October 2025, and a separate [subprocessor list](https://console.groq.com/docs/legal/subprocessors). The existence of those public terms is not evidence that the Einstein Minds account has accepted or is covered by a particular agreement, nor does it prove the applicable service order, region or current subprocessor notice state. Account-specific acceptance, region selection and the live ZDR setting remain **unverified**. No provider deletion request or deletion receipt was obtained.

#### Cloudflare Workers AI public policy and unresolved account controls

Cloudflare's [Workers AI Data Usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) documentation states that standard stateless inference does not retain Customer Content after processing and is not used to train models. The same policy describes exceptions or separate handling for stateful storage, AI Gateway logging/caching, application logs, batch and uploaded-file paths. Cloudflare's [Customer DPA v6.4](https://www.cloudflare.com/cloudflare-customer-dpa/) is effective 3 April 2026 when signed or otherwise agreed. The connected Cloudflare account's DPA acceptance, enabled features, AI Gateway logging/cache state, model route, region and active production flag values were not inspected. These are still evidence gates; no contract was accepted and no setting was changed.

#### Telemetry and logs

The 16 December read-only production unified-log query observed **1,725 events across 12 Supabase log sources** in its rolling 24-hour window. The observed window ran from 14 December 2026 17:53:12.531839 UTC through 15 December 2026 17:32:55.331267 UTC. Only source totals and attribute-key names were read; individual log values and messages were not read.

Key names include Auth actor/user identifiers; gateway URL/path/search, IP and user-agent metadata; authenticated-user and JWT subject/session references; function execution/request IDs; PostgreSQL session/query metadata; Storage request metadata; and Realtime trace identifiers. Source-code search did not find active PostHog, Datadog, Amplitude, Mixpanel, Logtail or Axiom integration. A `SENTRY_DSN` placeholder occurs only in an unrelated legacy shell file; no active Sentry initialization was found in the reviewed app source. This search does not enumerate platform-side drains or external administrative integrations. GitHub documents a 90-day default retention period for Actions artifacts/logs in public repositories; CI must use synthetic fixtures only. On 16 December 2026, the read-only Hostinger Node.js environment-variable list returned zero managed variable names; the last-day runtime-log query returned `total_lines: 0` and no log entries; the website web-server error-log query returned an empty list. No raw log messages or values were read. This does not inspect hidden `.env` files, CDN/access analytics, support/customer-success systems, external drains or provider-held copies. Those sinks remain unverified, and downstream log deletion therefore remains unverified.

The approved internal maximum for Supabase Free platform logs is one day. This approval does not override platform service retention behavior or establish that the current project setting has been changed. Application log minimization requirements must be implemented and tested; they are not presumed enforced merely because the policy now exists.

#### Backup and restore evidence

The Hostinger API showed daily scheduled snapshots of the Einstein Minds account's website files and two hosting databases. The latest scheduled snapshot was **15 December 2026 08:34:05 UTC**; the file snapshot was 292,242,139 bytes and the two database snapshots were 23,699 and 1,420 bytes. The API exposes a 49-day snapshot listing window. A new full Hostinger account backup completed at **15 December 2026 17:44:10 UTC**:
- Request ID: `01a27acb-586b-7deb-8f33-cf55a1848f37`
- Archive ID: `b7e3675d675b5188195bb417051ca185`

Hostinger's recent restore-history query returned zero records. No restore was executed, so recoverability is not proven and no production restore was attempted.

The Supabase organization is on the Free plan. Supabase's [Free-plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups) states that Free projects do not receive automatic daily database backups. The repository's manual logical-backup helper remains partial and excludes managed Auth/Storage data, Storage object bytes, Edge Function source/configuration, project secrets, Auth settings and hosting/DNS. No current encrypted off-device Supabase dump was verified. No closure-tombstone registry, signed tombstone sidecar, restore quarantine, replay worker or replay test currently proves that a pre-closure backup cannot reintroduce a closed account after restoration.

The approved maximum for customer-managed encrypted backup copies is 30 days. Hostinger-managed snapshots remain governed by provider expiry, and the account's exact expiry policy was not verified. Closure tombstones must be retained until every pre-closure snapshot expires plus the additional 30-day safety buffer. Actual restore suppression remains unimplemented.

#### Account export remains held

The account-export matrix is still `status: "incomplete"` and contains 22 source categories. The staging-only preview handler requires `ACCOUNT_EXPORT_PREVIEW_ENABLED=true`, rejects any non-staging hosted Supabase project ref, and always returns `manifest.status = "incomplete"` and `deployable: false`. Production has no `account-export-preview` Edge Function. The preview has no learner-facing UI or customer download path. Keep those boundaries in force until all 22 categories, cloud/current-device reconciliation, third-party redaction, secret exclusion, external processor/log/backup exclusions and all release gates are proven.

#### Disposition

Owner policy approval is complete. The remaining provider/account settings, contractual acceptance, third-party sinks, Supabase backup, restore rehearsal, tombstone replay and real deletion receipts remain unverified or unimplemented. No account was deleted, no subscription was cancelled, no refund issued, no provider deletion request sent, no DPA accepted, no provider setting changed, no hosted schema/function deployed, and no production application behavior modified.


#### Hostinger managed runtime log check — 16 December 2026

A read-only Hostinger API check for `einsteinminds.com` (the Node.js website) returned:
- Managed Node.js environment-variable names: **0** (values were not read).
- Last-day Node.js runtime log file: **0 raw lines**, **0 parsed entries** and **0 error/warning entries**.
- Website web-server error log: **0 lines**.
- Raw log messages and values inspected: **none**.

This is recorded as `inspected_no_entries`, not as proof that no application data can be logged elsewhere. The read-only APIs do not inventory hidden `.env` files, CDN/access logs, Hostinger support systems, separate analytics integrations or downstream processor logs. All such external sinks remain `not_verified`.

#### Production database and active Edge Function logging review — 16 December 2026

A read-only `pg_settings` query on the production project returned setting names/values only. Relevant current settings:
- `log_statement=ddl`; `log_min_duration_statement=-1`.
- `log_min_error_statement=error`; `log_parameter_max_length_on_error=0`.
- `log_connections=off`; `log_disconnections=off`.
- `auto_explain.log_min_duration=10000` (10 seconds); `auto_explain.log_analyze=off`.
- `pgaudit.log=none`; `pgaudit.log_parameter=off`.

This configuration does not enable routine DML statement logging or error parameter capture. DDL is logged. This is a settings snapshot, not an inspection of SQL log contents.

A read-only retrieval and static scan of all nine ACTIVE production Edge Function bundles found 87 console call sites across the function deployments (52 unique call sites when counting the byte-identical Agent v89 and Tutor-preview v77 source artifact once). Function-level counts and bundle fingerprints:
| Function | Version | Console call sites | Deployed bundle SHA-256 |
|---|---:|---:|---|
| agent | 89 | 35 | `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15` |
| agent-tutor-preview | 77 | 35 | `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15` |
| platform-api | 24 | 1 | `b38a00dafbd36312fcacc869c37870f18f4c29c867399c9b84d1aad7a47c0a73` |
| resource-search | 43 | 8 | `c4ca1479dd25ae0f4501cf7a28ae745c4ce003c50c4c35ec97efc10aaf5caf42` |
| admin-diagnostics | 18 | 0 | `f207e9b2b21154df17aa66adf63d2830bfdacfe80c9ea2bc705371ac8dbe6e1a` |
| resource-outbound | 34 | 2 | `3e490d71a70e13f013658e64eca591fcec2979091c8a623d2c2a4996f57b418e` |
| provider-introduction | 34 | 3 | `21d42096b6b766bc582856e8844782e9e4aaa4b1c6c7c8ec3ff07477f808ff5a` |
| paypal-subscriptions | 30 | 2 | `eb87b3ba8d741571f477351ca266420f40873fdcf2dc181820c96bff968deac6` |
| paypal-webhook | 27 | 1 | `52baa00bcb6c03fc1f47f14ed9274803bda6a70b269f7141dfdde539479ddafc` |

No direct learner prompt, transcript, raw tutor reply, Authorization header, access-token or refresh-token variable was found in a console call expression. The Agent benchmark logger emits provider mapping and aggregate metrics for an administrator-only synthetic benchmark and marks `learnerDataUsed:false`; the examined console call does not log candidate answer text. Some error paths do log dynamic exception objects/messages, resource/request IDs, provider/model metadata and status values. Those dynamic exception values were not sampled in production, so they are not certified free of personal or internal metadata.

Supabase's official Logs-in-Studio documentation states that Free-plan API/database logs have a one-day retention period. The current usage documentation describes possible future degraded-state behavior if a project exceeds its query allowance; the existing-organization grace period and enforcement status must be checked in the project usage dashboard. Production log-query allowance status was not independently inspected. [Supabase API/database log retention](https://supabase.com/docs/guides/observability/logs) · [Supabase Logs Query usage](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query)


#### Current provider data terms and DPA deletion clauses — rechecked 16 December 2026

**Groq.** The current [Your Data in GroqCloud](https://console.groq.com/docs/your-data) page says inference customer data is not retained by default. Inputs/outputs may be temporarily logged for reliability troubleshooting or suspected abuse for up to 30 days; Batch inputs/outputs are kept 30 days; fine-tuning weights/datasets remain until customer deletion. Global ZDR is available in Data Controls and disables customer-data retention for reliability/abuse monitoring; persistence features that require retention are disabled. Groq states customer data retained by the service is stored in U.S.-located GCP buckets. Its [Customer Data Processing Addendum](https://console.groq.com/docs/legal/customer-data-processing-addendum) §10 permits a deletion request before or at Services Agreement termination, with a maximum 180-day completion period, except legal retention and archived-backup copies (which are isolated and protected). This is a termination-scope commitment, not an individual account/learner deletion receipt. The Einstein Minds Groq account setting, service agreement/DPA acceptance, region and active subprocessor notices were not inspected.

**Cloudflare Workers AI.** The [Workers AI Data Usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) policy (last updated 16 October 2026) states that standard stateless inference content is not retained after processing/delivery and is not used to train models. It expressly excludes content deliberately stored through R2/KV/Durable Objects/Vectorize, AI Gateway logging/caching, application logs, asynchronous/batch processing, uploaded files/adapters and other stateful features. Cloudflare's [DPA v6.4](https://www.cloudflare.com/cloudflare-customer-dpa/) took effect 3 April 2026 and becomes applicable only when the customer signs or otherwise agrees. Clause 3.1(i) gives the customer the option to require deletion or return of all Personal Data (including copies) after agreement termination/expiry or completion of the service, except where applicable law requires retention; the clause specifies no number of days. Clause 4.4 provides 30 days' advance notice for new/replacement subprocessors and a 10-day objection window. Account-specific DPA acceptance and the actual production route, AI Gateway logging/cache, stateful features, models and region were not inspected.

**Disposition:** Public data terms and DPA clauses have been documented; account-specific contract acceptance and runtime settings remain unverified. No contract was accepted, no provider setting was changed, no provider deletion request was sent, and no provider deletion receipt was received.


#### Production database and active Edge Function logging review — 16 December 2026

A read-only `pg_settings` query on the production project returned setting names/values only. Relevant current settings:
- `log_statement=ddl`; `log_min_duration_statement=-1`.
- `log_min_error_statement=error`; `log_parameter_max_length_on_error=0`.
- `log_connections=off`; `log_disconnections=off`.
- `auto_explain.log_min_duration=10000` (10 seconds); `auto_explain.log_analyze=off`.
- `pgaudit.log=none`; `pgaudit.log_parameter=off`.

This configuration does not enable routine DML statement logging or error parameter capture. DDL is logged. This is a settings snapshot, not an inspection of SQL log contents.

A read-only retrieval and static scan of all nine ACTIVE production Edge Function bundles found 87 console call sites across the function deployments (52 unique call sites when counting the byte-identical Agent v89 and Tutor-preview v77 source artifact once). Function-level counts and bundle fingerprints:

| Function | Version | Console call sites | Deployed bundle SHA-256 |
|---|---:|---:|---|
| agent | 89 | 35 | `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15` |
| agent-tutor-preview | 77 | 35 | `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15` |
| platform-api | 24 | 1 | `b38a00dafbd36312fcacc869c37870f18f4c29c867399c9b84d1aad7a47c0a73` |
| resource-search | 43 | 8 | `c4ca1479dd25ae0f4501cf7a28ae745c4ce003c50c4c35ec97efc10aaf5caf42` |
| admin-diagnostics | 18 | 0 | `f207e9b2b21154df17aa66adf63d2830bfdacfe80c9ea2bc705371ac8dbe6e1a` |
| resource-outbound | 34 | 2 | `3e490d71a70e13f013658e64eca591fcec2979091c8a623d2c2a4996f57b418e` |
| provider-introduction | 34 | 3 | `21d42096b6b766bc582856e8844782e9e4aaa4b1c6c7c8ec3ff07477f808ff5a` |
| paypal-subscriptions | 30 | 2 | `eb87b3ba8d741571f477351ca266420f40873fdcf2dc181820c96bff968deac6` |
| paypal-webhook | 27 | 1 | `52baa00bcb6c03fc1f47f14ed9274803bda6a70b269f7141dfdde539479ddafc` |

No direct learner prompt, transcript, raw tutor reply, Authorization header, access-token or refresh-token variable was found in a console call expression. The Agent benchmark logger emits provider mapping and aggregate metrics for an administrator-only synthetic benchmark and marks `learnerDataUsed:false`; the examined console call does not log candidate answer text. Some error paths do log dynamic exception objects/messages, resource/request IDs, provider/model metadata and status values. Those dynamic exception values were not sampled in production, so they are not certified free of personal or internal metadata.

Supabase's official Logs-in-Studio documentation states that Free-plan API/database logs have a one-day retention period. The current usage documentation describes possible future degraded-state behavior if a project exceeds its query allowance; the existing-organization grace period and enforcement status must be checked in the project usage dashboard. Production log-query allowance status was not independently inspected. [Supabase API/database log retention](https://supabase.com/docs/guides/observability/logs) · [Supabase Logs Query usage](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query)


#### Hostinger auxiliary account logs — 16 December 2026

The read-only Hostinger Node.js environment-variable inventory returned no managed variable names, the last-day Node.js runtime-log API returned `total_lines: 0` and no entries, and the website web-server error-log API returned an empty list. However, listing the hosting account's home-level `.logs` directory revealed two auxiliary files: `error_log_thesupertalent_welovepin_com` (27,776 bytes) and `mail.log` (1,117 bytes). Their contents and site attribution were not inspected. Home-root and site-root listings did not reveal a root-level `.env`, but no recursive hidden-file scan was performed. CDN/access logs, support/customer-success systems, external drains and downstream provider logs remain unverified. No log contents or raw secret values were read.



## 10. Owner-supplied Cloudflare account and route evidence — 18 December 2026

The account owner supplied Cloudflare dashboard screenshots while signed in to the account displayed as **Default account**.

### Account plan and Workers AI usage

- Cloudflare Billing → Subscriptions showed **Workers Free — Active**.
- The same subscription page separately showed **R2 Paid** (renewal displayed as 16 January 2027). This is a distinct storage subscription and does not change the Workers compute plan.
- Cloudflare AI → Workers AI overview showed **0/10k Neurons used today**, Text Generation at 0 Neurons, and “No usage in this time range” for the displayed Last 24 hours view.
- These screenshots verify the displayed account plan and usage snapshot only. They do not establish future spend limits beyond Workers Free behavior, provider contract acceptance, or the absence of non-Workers-AI logging.

### R2 scope

The R2 overview showed one bucket, `ham-designstudio-files`, containing 15 objects (973.05 KB) and displayed $0.00 current billable usage, with zero Class A and Class B operations for the displayed period. The account owner explicitly confirmed that Einstein Minds does **not** use this bucket. It is therefore excluded from Einstein Minds' application data-flow, learner-data retention, backup and deletion scope based on owner confirmation. No new R2 bucket is required for the current application or AI inference architecture. No bucket, object, subscription or billing setting was changed.

### Production Cloudflare architecture

Read-only retrieval of live production Supabase `agent` v89 confirmed that the optional Workers AI adapter calls the Cloudflare account API directly:

`https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1/chat/completions`

No dedicated `workers.dev` application Worker or AI Gateway is required by this implementation. Groq remains the default provider. Normal Cloudflare routing remains gated by the explicit server-side enablement, Workers Free operator attestation, benchmark approval, valid account ID/token and model allowlist. The administrator-only pilot/benchmark uses synthetic tasks. The account's actual Edge Function secret values and the current value of each routing flag were not read; do not infer runtime enablement from source code alone.

The owner also identified two unrelated Workers in the Cloudflare dashboard. `restless-queen-0c0b` opens an old Welovepin site, and `winter-lab-9f58` does not open an application. No repository reference ties either Worker to Einstein Minds. Neither is required by the current production integration. Neither was modified or deleted.

### Latest production function inventory and route-log check

A fresh production inventory returns **10 ACTIVE Edge Functions**, correcting earlier nine-function inventories:
- `agent` v89 and `agent-tutor-preview` v77 (same deployed bundle SHA-256: `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15`);
- `agent-rollback-v45` v17;
- `platform-api` v24;
- `resource-search` v43;
- `admin-diagnostics` v18;
- `resource-outbound` v34;
- `provider-introduction` v34;
- `paypal-subscriptions` v30; and
- `paypal-webhook` v27.

The extra `agent-rollback-v45` function remains ACTIVE and JWT-protected. Its source does not include the current strict Groq host allowlist/redirect guard; its provider route reads `LLM_BASE_URL` directly. No rolling 24-hour runtime events were returned for that function UUID, and no matching Hostinger frontend reference was found in the inspected current application files. This suggests it is dormant but callable; absence of recent log events does not prove it cannot be invoked. Its disposition requires a separately approved controlled change and regression/rollback plan. It was not disabled or modified.

A read-only rolling log query found 12 occurrences of “Cloudflare”/“Workers AI” in Supabase `function_edge_logs`; all corresponded to request-ingress metadata for `platform-api` (8 events) and `resource-search` (4 events), not the `agent` function. This query does not establish that the optional Workers AI route was used. The Cloudflare dashboard showed no Workers AI usage in its displayed 24-hour period. No prompt or response log values were inspected.

### Current disposition

The Cloudflare Workers Free plan and displayed Workers AI usage have now been evidenced by owner-provided screenshots. The Einstein Minds R2 non-use is owner-confirmed. The direct Cloudflare Workers AI integration is source-verified, but its production secret/flag values, Cloudflare DPA acceptance, account-level logging/storage exceptions and complete external telemetry-sink inventory remain unverified. The optional GPU route remains gated; do not enable it or create another Worker/bucket as part of this evidence reconciliation.

No Cloudflare settings, credentials, routes, Workers, R2 objects, subscriptions, production Edge Functions or live application settings were modified. This addendum does not close the remaining provider-contract, backup/restore or account-closure/deletion proof gates.
