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
