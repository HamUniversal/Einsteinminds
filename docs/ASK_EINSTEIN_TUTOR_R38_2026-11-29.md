# Ask Einstein Tutor R38 — Evidence-Aligned Curriculum & Assessment Intelligence
Date: 2026-11-29
Scope: Existing Ask Einstein Tutor policy, task classifier and bounded output budget only.

## Release summary
R38 unifies the R37 adaptive cognitive learner contract with a curriculum-and-assessment intelligence layer. It connects goals, outcomes, curriculum progression, instruction, assessment tasks, evidence, interpretation, feedback and instructional improvement.

## R38 capability layer
- Backward design from intended learning outcomes and observable success criteria.
- Curriculum coherence across developmental, horizontal and vertical progression.
- Source-integrity rules for official curricula, standards and examination specifications.
- Purpose-aware diagnostic, formative, interim, summative and assessment-as-learning decisions.
- Assessment reasoning connecting cognition, observation and interpretation.
- Assessment blueprint construction and question craftsmanship.
- Item quality review for alignment, clarity, answer-key correctness, cognitive demand, fairness and leakage.
- Analytic and holistic rubric design, marking calibration and actionable feedback.
- Evidence sufficiency, triangulation and limits on mastery claims.
- A formative improvement loop and evidence-led differentiation.
- Accessibility, fairness and academic-integrity safeguards.
- Examination-readiness and project/portfolio assessment.
- Request-sensitive output formats that avoid forcing assessment design into ordinary tutoring.

## Runtime integration
- Renames the unified R37 policy constant to R38 and appends the R38 operating contract, preserving R37 content.
- Adds a teach-mode structured-task classifier for explicit curriculum, lesson plan, course, assessment, quiz, exam, rubric, marking and evaluation requests.
- Routes these explicit tasks through the existing deeper reasoning selection.
- Raises the bounded response budget to 3,600 tokens for substantial curriculum/assessment authoring; existing pathway/diagnostic budget and normal teaching budgets remain.
- Does not add provider calls, providers, tools, modes or request flags.

## Safeguards preserved
- Exact existing request/response contract and existing teach mode.
- Existing flags: path_request, diagnostic_request, repair_request.
- Exact EM_STATE keys, subject/level allowed values, pathway/diagnostic/misconception structures and state parser.
- Existing R37 IPO, diagnosis, scaffolding, metacognition, transfer, knowledge, multi-method, project, AI/research, accessibility, EQ and safety principles.
- Existing JWT verification, authenticated user validation, permissions, entitlements, quotas/credits, provider routing/fallback, CORS and resource-directory behavior.
- No frontend, database schema, migration, RLS, payment, PayPal, secrets, provider or unrelated route changes.
- No claim of official alignment, standardized measurement, psychometric validity, browsing, execution, portfolio persistence or live assessment unless supported by actual evidence.
- Existing rollback function remains untouched.

## Design references
- National Research Council, *Knowing What Students Know*: https://nap.nationalacademies.org/catalog/10019/knowing-what-students-know-the-science-and-design-of-educational
- OECD, *Unlocking High-Quality Teaching*: https://www.oecd.org/en/publications/unlocking-high-quality-teaching_0f6c3f8a-en.html
- AERA / APA / NCME, *Standards for Educational and Psychological Testing*: https://www.testingstandards.net/

These references inform design principles; they do not establish that R38 has been independently validated.

## Validation and acceptance
- Run node scripts/validate-tutor.mjs and node scripts/validate-release.mjs in CI.
- Live authenticated browser acceptance, representative task trials, provider load testing and learner-facing validation remain independent acceptance activities.
- No learner session or paid assessment-generation request was run during implementation.
