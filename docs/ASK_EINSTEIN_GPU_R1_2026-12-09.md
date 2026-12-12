# Ask Einstein GPU Intelligence R1 — Zero-cost serverless GPU adapter

**Date:** 2026-12-09  
**Scope:** Ask Einstein Tutor inference only.  
**Branch:** `feature/ask-einstein-gpu-r1-zero-cost-20261209`  
**Production status:** Not enabled or deployed.

## Goal

Add an optional, isolated serverless-GPU inference route for advanced Tutor requests while keeping the existing R52 Groq path as the default and fallback.

## GPU provider

Cloudflare Workers AI is the selected adapter because its official documentation describes serverless GPU inference and a Workers Free allocation of 10,000 neurons per day. On the Workers Free plan, requests beyond the daily allocation fail until the quota resets. A Workers Paid account can incur usage charges above the included daily allowance.

Source references:
- https://developers.cloudflare.com/workers-ai/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/

The initial allowlist is deliberately narrow:
- `@cf/openai/gpt-oss-20b` (default).
- `@cf/openai/gpt-oss-120b` (optional administrator-selected alternative).

The adapter excludes models identified by Cloudflare as requiring a paid billing method.

## Isolation and zero-cost guard

The GPU route is disabled by default. It can only be selected when all of the following are true:
- `EINSTEIN_GPU_ENABLED=true`
- `EINSTEIN_GPU_FREE_PLAN_CONFIRMED=true`
- `EINSTEIN_GPU_BENCHMARK_APPROVED=true`
- `CLOUDFLARE_ACCOUNT_ID` contains a valid account ID.
- `CLOUDFLARE_AI_API_TOKEN` is configured server-side.
- The model is in the adapter's allowlist.

**Important:** The free-plan flag is an explicit operator attestation; the application cannot independently inspect the Cloudflare billing plan with the available credentials. Set it only after verifying that the Cloudflare account is on the Workers Free plan. A separate benchmark-approval flag is required only after comparative educational-quality tests demonstrate improvement. Do not configure this adapter on a Workers Paid account, add paid billing for this feature, or upgrade the account. The Free plan quota is limited and may be exhausted; in that case the GPU request is abandoned and the existing Groq path is used.

No Cloudflare credentials were present in the connected Einstein Minds project during this implementation. Therefore the feature remains disabled. No secrets were created, changed or deployed.

## Routing

- Only advanced, structured or explicitly worked-solution Tutor requests are eligible.
- Ordinary Ask modes and simple Tutor requests remain on the existing provider.
- Cloudflare inference uses the OpenAI-compatible chat-completions endpoint.
- The GPU request has a shorter timeout than the existing Tutor request.
- HTTP errors, quota exhaustion, capacity failures and network errors fall back to the existing provider.
- Existing authentication, authorization, quota consumption, assessment lifecycle, learning state, prompt construction, response processing and API envelope remain unchanged.
- The response provider field identifies the actual provider. The legacy Ask Einstein client accepts both supported provider values.

## Files

- `supabase/functions/_shared/einstein-gpu.mjs` — isolated config guard, Tutor eligibility rule and request builder.
- `supabase/functions/agent/index.ts` — optional disabled-by-default routing for production Tutor requests.
- `supabase/functions/agent-tutor-preview/index.ts` — exact byte-parity copy.
- `classic/index.html` — legacy Ask Einstein client provider allowlist and accurate provider telemetry.
- `scripts/validate-einstein-gpu.mjs` — local adapter tests.
- `.github/workflows/validate-release.yml` — type-check and test steps.
- `docs/ASK_EINSTEIN_GPU_R1_2026-12-09.md` — implementation and activation notes.

## Validation and activation

Automated tests validate default-off behavior, the explicit free-plan guard, required credentials, strict model allowlisting, Tutor-only eligibility, token bounding and request construction. No live model request is made by CI.

A live GPU call requires Cloudflare account credentials and confirmation that the account is on the Workers Free plan. Because those credentials were not available, no live GPU request, free quota verification, production deployment or learner traffic change is claimed.

The current R52 Tutor remains the active production path until the credentials are configured and a controlled GPU inference benchmark passes.


## Administrator-only GPU smoke test (2026-12-10)

The controlled pre-approval pilot uses an exact Ask Einstein prompt:

`RUN EINSTEIN GPU PILOT BENCHMARK`

Add `EINSTEIN_GPU_PILOT_ENABLED=true` to production Edge Function Secrets. Keep `EINSTEIN_GPU_ENABLED=false` and `EINSTEIN_GPU_BENCHMARK_APPROVED=false`.

The command is checked against the existing server-trusted administrator identity and runs three fixed, synthetic education checks directly against the allowlisted Cloudflare model. It executes before learner quota consumption and without learner history, learning-state writes, or message persistence. Normal Tutor requests cannot use the GPU while the pilot is pending. The response reports the direct Cloudflare provider, model, pass/fail per check, latency, and token usage. Do not mark the benchmark approved merely because the smoke test passes; a broader quality review is still required.


## Comparative benchmark R2 — Groq vs Cloudflare (2026-12-12)

The administrator-only command is:

`RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2`

R2 runs a fixed suite of 30 synthetic educational tasks across mathematics, science, reading, writing/language, misconception correction and adaptive problem solving. Each task is sent to both providers with the same system prompt, task prompt, output contract, temperature, token budget and reasoning effort. The comparison uses the matching GPT-OSS 20B model family: Groq `openai/gpt-oss-20b` and the configured Cloudflare Workers AI model (default `@cf/openai/gpt-oss-20b`).

The run is capped at 30 Cloudflare calls and 30 Groq calls, processes three paired tasks at a time (six provider requests concurrently), and applies a nine-second timeout to each provider request. The Groq baseline requires `GROQ_API_KEY` (or the existing `LLM_API_KEY` fallback) and an HTTPS `LLM_BASE_URL` whose hostname is exactly `api.groq.com`. It does not use model discovery or route normal learner traffic.

R2 requires the existing `EINSTEIN_GPU_PILOT_ENABLED=true` gate, a valid Cloudflare account/token, and the explicit `EINSTEIN_GPU_FREE_PLAN_CONFIRMED=true` operator attestation. The implementation does not set or require `EINSTEIN_GPU_BENCHMARK_APPROVED=true`. It runs before learner quota consumption, does not read learner history/context, writes no learner records, and does not change any routing or approval secret.

The report includes per-provider objective pass counts, completion, mean/median/p95 latency, token totals where supplied, per-subject breakdowns, randomized A/B response pairs, a provider key, and blank human-review score sheets. Automated structural indicators (valid response schema, substantive explanation, suitable step structure, support note and formative question) are only screening signals; they are not an AI-quality judgement. A human must score the blinded responses for accuracy, teaching clarity, adaptivity, age appropriateness and actionable next steps before any go/no-go decision.

**Cost guard:** R2 makes 30 Cloudflare inference requests in one execution. Verify the Cloudflare account is actually on Workers Free and check current neuron usage before running. The code can validate only the operator's free-plan attestation; it cannot independently read the account billing plan or reserve a neuron budget. If the Cloudflare Free daily allocation is exhausted, requests may fail; a Paid account can incur charges above its included daily allocation. Do not run R2 on a Paid account or change/upgrade a plan for this test.

CI validates the fixed task count, strict command matching, objective evaluators, rubric calculations, provider summaries, administrator gating and production/preview Agent byte parity. CI makes no live provider requests.


## Comparative benchmark R2.1 corrective update (2026-12-12)

R2.1 preserves the same 30-task, paired Groq-versus-Cloudflare structure and administrator-only command. It corrects evaluation/reporting defects identified when reviewing the first R2 output:

- Objective answer patterns are evaluated across the structured instructional content (answer, explanation and steps), so a correct fact is not marked wrong solely because it appears in a different response field. Exact task-specific answer patterns remain in force; for example, the mean task still requires 7, so a response that computes 8 is a genuine failure.
- Text matching normalizes Unicode punctuation (including curly apostrophes), dash variants, compatibility characters and repeated whitespace without stripping meaningful accents from languages.
- The series-circuit item accepts a correct statement that the *other* bulb goes out; it does not require the inaccurate or irrelevant phrase "both bulbs".
- The equation-scaffold item now explicitly tests answer ownership. It asks the model to teach the next operation without calculating or disclosing x, and flags the response if the target result is revealed before the check question.
- Provider request failures and invalid structured outputs are reported separately. Objective pass percentages use only successfully parsed responses that were actually evaluated; a timeout or provider HTTP failure is not counted as an educationally incorrect answer. Latency statistics still include attempted calls where a duration is available.
- The A/B provider mapping, provider-labelled raw results, model identity and provider-level aggregate metrics are removed from the returned benchmark payload and blind-review text. The mapping and aggregate metrics are retained only in administrator Edge Function logs under the run ID, so the reviewer can score candidates before provider identity or comparative totals are consulted.
- The report labels the build R2.1 and retains explicit safeguards: administrator-only access, synthetic prompts, no learner data, no learner-quota consumption, no persistent learner records, no general GPU routing, and no change to the benchmark-approval flag.

One R2 task prompt (the equation-scaffold task) is deliberately tightened to test an unanswered next step rather than a revealed final answer. Therefore R2.1 should be treated as the corrected evaluation baseline, not as a directly comparable rerun of the original R2 scores. The benchmark still requires human review of accuracy, teaching quality, adaptivity, age appropriateness and next-step usefulness. Automated checks remain screening signals, not approval.

The command remains:

`RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2`

No provider secret, learner routing flag, general benchmark approval flag, or billing setting is changed by R2.1.
