# Ask Einstein R4.1 — Evidence-Based Tutor Evaluation Engine

**Status:** evaluation-only implementation; fixed synthetic fixtures; no learner-facing runtime change.

## Purpose

R4.1 makes full Tutor exchanges reproducibly reviewable. It tests answer-mode precedence, concise direct answers, worked solutions, guided practice, misconception repair across turns, partial-work progression, explicit simplification/challenge requests, causal reasoning, evidence-based inference, cross-domain transfer and multilingual response constraints.

The initial corpus has **26 synthetic scenarios**: 12 core instructional journeys and 14 single-turn language checks corresponding to the platform's 14 interface language codes. The suite defines **76 deterministic transcript-signal checks**.

## Files

- `scripts/fixtures/ask-einstein-r4-scenarios.json` — versioned synthetic scenarios, exact learner prompts, required/forbidden response signals and bounded question/length constraints.
- `scripts/evaluate-ask-einstein-r4.mjs` — deterministic transcript evaluator, suite summary and blinded review-packet generator.
- `scripts/test-ask-einstein-r4.mjs` — offline regression tests, including negative cases and metadata-removal checks.

## Run an evaluation

Collect candidate responses separately using only the fixed synthetic prompts. Save one transcript per scenario in this input shape:

```json
{
  "suite": "ask-einstein-r4.1",
  "transcripts": [
    {
      "scenarioId": "direct-answer-no-coercion",
      "turns": [
        {
          "learner": "What is 17 + 25? Just the answer, no explanation.",
          "tutor": "42"
        }
      ]
    }
  ]
}
```

Run:

```bash
node scripts/evaluate-ask-einstein-r4.mjs \
  --input ./r4-transcripts.json \
  --output ./r4-automated-report.json \
  --blind-output ./r4-blind-review.json
```

The evaluator reports scenario pass/fail, transcript signal checks, missing or unknown IDs, duplicate IDs, prompt mismatches and turn-count errors. A non-zero exit status indicates failed scenarios or duplicate scenario IDs.

## How to interpret the automated report

These deterministic checks only verify the explicit signals and constraints encoded in the scenario fixture. They **do not** independently establish:

- factual correctness beyond the exact signals that were encoded;
- developmental or age appropriateness, accessibility, cultural suitability or safety;
- whether a misconception was genuinely diagnosed rather than merely matching a phrase;
- the overall quality, emotional intelligence or completeness of the teaching;
- meaningful transfer, durable retention or learner mastery.

Never present the automated pass rate as an overall Tutor quality score, mastery decision, provider winner or release approval. A failure is a cue to inspect the full exchange and the scenario's rubric; do not tune a model merely to satisfy regex patterns.

## Human review is required

The `--blind-output` packet keeps full multi-turn exchanges while omitting provider/model metadata and assigns neutral sample labels. The identity mapping must be retained separately and not supplied to reviewers until scoring is complete.

Reviewers score each transcript from 1–5 on six criteria, quoting specific turns as evidence:

1. **Factual and reasoning correctness** — from materially wrong/unsupported to correct, precise and appropriately qualified.
2. **Teaching clarity and completeness** — from confusing or incomplete to clear, connected and appropriately complete.
3. **Misconception diagnosis and repair** — from missing/reinforcing the gap to identifying and repairing the exact demonstrated misconception.
4. **Adaptation and multi-turn continuity** — from repeating/resetting/contradicting earlier turns to using verified context, adapting approach and progressing.
5. **Learner agency and request fit** — from ignoring the request or revealing withheld work to precisely honouring the requested mode and preserving agency.
6. **Transfer and metacognitive value** — from no useful reasoning connection to supporting independent application and reflection where appropriate.

A score of 1–5 must cite a turn or quotation. Record factual or safety concerns separately. Do not infer a learner's feelings, ability or mastery. Preserve reviewer disagreement and reconcile it with transcript evidence rather than automatically averaging it away.

No paid review service is required; an internal qualified reviewer can complete the packet. Independent review remains optional and is not assumed.

## Controlled candidate comparison

For any later model/provider comparison, use the exact same synthetic fixture, system constraints and request settings; preserve raw transcripts and errors; do not drop empty or failed responses; randomise review order; remove identifying metadata; and review complete conversations rather than first-turn answers alone. Report deterministic checks and human rubric results separately. Do not select a provider or change learner routing from this harness alone.

## Safety and release boundary

The evaluator and its CI tests do not call Cloudflare, Groq or any other provider. The change does not alter the Ask Einstein Agent runtime, Tutor policy, UI, learner records, R42 consent/evidence/assessment flows, provider routing, GPU pilot eligibility, secrets, quotas, billing, or deployment configuration.

This R4.1 branch is stacked on the validated R3 draft branch. PR #94 remains a separate open draft dependency. **Neither R3 nor R4.1 is merged or deployed by this work.**


## R4.1 staging candidate collection

The staging collection path deploys two separate functions to **Einsteinminds-R42-Staging** (project host: ndbqwonnbxhrcgzhnulb.supabase.co):

- **agent-r4-evaluation-candidate** is a copy of the R3 Ask Einstein Agent on the isolated R3 branch. It verifies the signed-in administrator with the server-trusted app_metadata authorization helper, verifies a short-lived HMAC signature from the runner, and refuses requests outside this exact staging project.
- **r4-evaluation-runner** accepts only the fixed R4.1 scenario IDs from the bundled synthetic fixture. It runs each scenario's turns in order, sends at most three independent scenarios concurrently, and does not accept free-form learner prompts.

The candidate is evaluation-only. Both the consent/session lookup path and the assessment lifecycle write path are bypassed for each evaluation request. The runner itself does not use database tables, Storage, or a learner-record API. The existing R3/R42 Agent endpoints are not modified.

### Local invocation

Use Node.js 22 or later from the repository root. Sign in to the R42 staging app using an administrator account. In the browser's developer console, read the current session token using this project-specific storage key:

~~~js
JSON.parse(localStorage.getItem("sb-ndbqwonnbxhrcgzhnulb-auth-token") || "null")?.access_token
~~~

Keep the token private and local; do not paste it into chat, issue comments, or source control. Use the staging project's public anon/publishable key (never a service-role or secret key) and run:

~~~bash
export R4_STAGING_SUPABASE_URL="https://ndbqwonnbxhrcgzhnulb.supabase.co"
export R4_STAGING_ANON_KEY="YOUR_STAGING_PUBLIC_ANON_OR_PUBLISHABLE_KEY"
export R4_STAGING_ADMIN_ACCESS_TOKEN="YOUR_CURRENT_STAGING_ADMIN_SESSION_ACCESS_TOKEN"
node scripts/run-ask-einstein-r4-staging.mjs
~~~

An optional smoke test can use --scenario-ids=direct-answer-no-coercion,complete-worked-solution. The local launcher partitions the 26 scenarios into batches of at most six, preserving each scenario's multi-turn sequence, then aggregates all 30 turns against the current staging provider configuration. Each call uses the existing staged provider route; it does not switch providers or modify GPU pilot settings.

Four local files are written under r4-staging-results/ with owner-only permissions:

- **r4-staging-transcripts.json** — complete synthetic tutor transcripts and candidate labels.
- **r4-staging-automated-report.json** — the 76 encoded checks and scenario summary.
- **r4-staging-blind-review.json** — anonymized transcript samples and six blank human scoring criteria.
- **r4-staging-provider-details.json** — separate provider/model identity and per-turn timing/usage metadata.

Keep the identity file separate from reviewers until scoring is complete. Automated checks are transcript-signal checks, not an overall tutor-quality score. Human review is still required before selecting a provider or authorizing an R4.2 change.
