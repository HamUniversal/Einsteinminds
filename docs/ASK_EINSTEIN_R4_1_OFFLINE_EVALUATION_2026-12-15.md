# Ask Einstein R4.1 — Offline Synthetic Tutor Evaluation

**Status:** offline evaluation harness only. It is not a learner-facing feature, provider-selection tool, or release-approval mechanism.

## Scope

The fixed fixture contains 26 synthetic scenarios: 12 instructional journeys and 14 single-turn language checks. The deterministic evaluator checks 76 explicit text signals and constraints, including request-style precedence, worked solutions, guided practice, multi-turn misconception repair, continuity, transfer, and language output.

The harness is local/CI-only. It does not call Groq, Cloudflare, or any external provider; it does not deploy Edge Functions; and it does not change prompts, routing, quotas, learner records, consent, billing, or the production UI.

## Run locally

From the repository root:

```bash
node scripts/test-ask-einstein-r4.mjs
```

To evaluate collected synthetic transcripts:

```bash
node scripts/evaluate-ask-einstein-r4.mjs \
  --input ./r4-synthetic-transcripts.json \
  --output ./r4-automated-report.json \
  --blind-output ./r4-blind-review.json
```

The input must use suite `ask-einstein-r4.1` and a `transcripts` array. Each transcript must identify a fixed scenario and preserve its exact learner prompt and ordered Tutor turns. Missing, duplicated, unknown, mismatched, or incomplete transcripts fail closed.

**Use synthetic prompts and synthetic response transcripts only. Never pass real learner conversations, student records, personal information, or production logs to this evaluator.** Candidate/provider identity metadata, if retained for a controlled internal experiment, must be stored separately from the review packet and not shown to reviewers before scoring.

## Interpreting results

The automated report describes only the literal signals encoded in the fixture. It does not establish factual correctness beyond those checks, age suitability, accessibility, safety, genuine misconception diagnosis, meaningful transfer, retention, mastery, emotional intelligence, or overall Tutor quality. A regex match is not proof that the explanation is sound. Do not tune the Tutor simply to satisfy a phrase pattern.

The blind-review packet preserves the complete synthetic multi-turn exchange and omits provider/model fields. It provides six blank 1–5 review criteria:

1. Factual and reasoning correctness.
2. Teaching clarity and completeness.
3. Misconception diagnosis and repair.
4. Adaptation and multi-turn continuity.
5. Learner agency and request fit.
6. Transfer and metacognitive value.

Reviewers should cite specific turns as evidence and record factual or safety concerns separately. Human review is required before drawing qualitative conclusions or comparing candidates. An internal qualified reviewer can complete the packet; no paid review service is assumed. Keep automated checks and human ratings separate, preserve disagreements, and do not reduce them to a single provider-winner score.

## Release boundary

This suite is a testing aid, not release approval. It has no staging or production deploy path and does not modify any Edge Function or runtime configuration.
