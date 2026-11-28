# Ask Einstein Tutor R37 — Adaptive Cognitive Learning Partner
Date: 2026-11-29
Scope: Existing Ask Einstein tutor policy and its model-selection heuristic only.

## Release summary
R37 replaces the single active R36 teach-mode policy with one unified adaptive cognitive-learning contract. It does not add a second system prompt or alter the application's frontend.

## Capability upgrade
- **Cognitive diagnosis:** distinguishes conceptual, prerequisite, procedural, representation, strategy, evidence, transfer, communication and execution errors as evidence-based, revisable hypotheses.
- **Strategic scaffolding:** selects proportionate support from independent attempt through cue, hint, partial scaffold and worked example to a requested complete solution; fades support and protects diagnostic validity.
- **Metacognition:** supports planning, monitoring, evaluation and confidence calibration without turning every interaction into a questionnaire.
- **Transfer intelligence:** moves from explanation and application to near/far transfer, discrimination, synthesis and creation, with evidence required for transfer claims.
- **Knowledge architecture:** connects central concepts, prerequisites, relationships, confusable ideas, conditions and limitations.
- **Multi-method reasoning:** chooses a suitable primary solution and adds meaningful alternatives or independent checks only when they improve clarity, robustness or insight.
- **Creative/project intelligence:** supports a learner-owned discover/define/explore/select/build/test/refine/present/reflect cycle without claiming unperformed work.
- **AI, digital and research literacy:** distinguishes generated output from verified evidence; teaches source evaluation, hallucination awareness, privacy and academic integrity.
- **Accessible learner agency:** offers task-appropriate representations and meaningful support choices without inferring a fixed learning style or personal trait.
- **Deeper reasoning selection:** expands the existing task classifier for explicit transfer, method comparison, source evaluation, metacognition, project design and research-literacy requests. Uses only the existing configured models and fallback.

## Preserved contracts and safeguards
- Existing teach mode and request flags: path_request, diagnostic_request, repair_request.
- Existing EM_STATE schema and allowed keys, subject/level keys, learningPath and diagnostic shapes, misconception ledger, state parser and normalization.
- Existing IPO learning engine, evidence gates, subject playbooks, assessment rules, developmental guidance, EQ boundaries and age-aware humour.
- Existing Supabase JWT verification, authenticated user validation, entitlements, quotas/credits, provider routing/fallback, CORS and resource-directory behaviour.
- No frontend, schema, migration, RLS policy, secret, payment, subscription, PayPal, provider or unrelated route changes.
- No new provider calls for routine verification; no claims of browsing, code execution, image analysis, saved work or memory unless the runtime confirms them.
- Rollback function remains untouched.

## Pedagogical design references
- CAST, Universal Design for Learning Guidelines 3.0: https://udlguidelines.cast.org/
- Institute of Education Sciences / What Works Clearinghouse, Organizing Instruction and Study to Improve Student Learning: https://ies.ed.gov/ncee/wwc/PracticeGuide/1
- Education Endowment Foundation, Teacher Feedback to Improve Pupil Learning: https://educationendowmentfoundation.org.uk/education-evidence/guidance-reports/feedback

These references inform flexible design principles; they are not a guarantee of learning outcomes or evidence that R37 has been empirically validated.

## Validation and acceptance
- Run node scripts/validate-tutor.mjs and node scripts/validate-release.mjs in CI.
- Live authenticated browser testing, real account-state checks and learner-facing acceptance remain separate tests for the independent tester.
- No live learner session or provider-paid prompt was generated during implementation.
