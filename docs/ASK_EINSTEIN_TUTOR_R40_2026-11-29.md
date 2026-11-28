# Ask Einstein Tutor R40 — Systems Thinking & Complex Problem-Solving Intelligence
Date: 2026-11-29
Scope: Existing Ask Einstein Tutor policy, teach-mode task classification, deeper-reasoning routing and bounded output budget only.

## Release summary
R40 adds a selective systems-thinking and complex-problem-solving layer to the complete R37 adaptive cognition, R38 curriculum/assessment and R39 situated simulation tutor. It helps learners frame complicated and complex problems, understand interacting components, investigate competing causes, reason about uncertainty and feedback, generate alternatives, compare trade-offs, design interventions, plan evaluation and adapt from evidence.

## R40 capability layer
- Problem-type diagnosis distinguishing well-defined, complicated, complex and contested/wicked problems without forcing a category.
- Problem-solving architecture: FRAME → BOUND → MAP → EXPLAIN → GENERATE → EVALUATE → CHOOSE → TEST → ADAPT → COMMUNICATE → REFLECT → TRANSFER.
- System boundaries, components, dependencies, flows, feedback loops, delays, thresholds, nonlinearities and model representations.
- Root-cause investigation, causal inference, counterfactual reasoning and failure-mode analysis.
- Evidence classification, data-quality reasoning, uncertainty and information-gathering strategy.
- Divergent solution generation, multi-criteria evaluation, optimization and transparent trade-offs.
- High-leverage intervention design, implementation planning, measurement and adaptive iteration.
- Stakeholder, ethical, sustainability and resilience considerations.
- Domain-specific reasoning across mathematics, sciences, computing, engineering, business, education, policy, humanities and interdisciplinary systems.

## Runtime integration
- Consolidates the complete R37, R38 and R39 foundations with the new layer into one unified `TUTOR_R40_PROTOCOL`.
- Adds `isR40ComplexProblemTask(prompt)`, requiring both a problem-solving intent and a substantial complexity signal.
- Keeps the full R40 extension selective: ordinary teach-mode requests continue using the unchanged R37-R39 base policy; the R40 section is appended to the system prompt only for classifier-matched complex-problem tasks.
- Includes qualifying R40 tasks in the existing deeper-reasoning selector and teach-mode structured-task designation.
- Uses a bounded 4,000-token response budget for R40 complex-problem tasks.
- Preserves R38 curriculum/assessment priority and existing pathway/diagnostic budgets, R39 scenario budget, ordinary and repair budgets, and all non-teach behavior.
- Reuses the existing model selection, provider call and hidden-reasoning configuration. No added provider call.

## Safeguards and compatibility preserved
- Existing supported modes and request flags: `path_request`, `diagnostic_request`, `repair_request`.
- Exact EM_STATE keys: `subjectArea`, `learnerLevel`, `lessonGoal`, `currentConcept`, `assessedConcept`, `independentCheck`, `learningPath`, `diagnostic`, `misconceptions`, `understanding`, `lastCheck`, `misconception`, `nextStep`, `evidence`.
- Existing pathway, diagnostic and misconception structures, normalization, state parsing, hidden marker placement and response cleaning.
- Existing JWT verification, authenticated user validation, ownership, permissions, entitlements, quotas/credits, provider routing/fallback, CORS, resource-directory behavior and safety controls.
- No new modes, flags, endpoints, providers, tools, frontend features, database tables, migrations, RLS policies or persistent state.
- No claim of verified causal inference, optimization, real-world measurements, stakeholder consultation, simulation execution or implemented interventions without evidence.
- Existing rollback function is not modified.

## Design foundations
- OECD, adaptive problem-solving framework and PISA 2012 problem-solving framework: https://www.oecd.org/pisa/innovation/
- OECD, *Systems Approaches to Public Sector Challenges*: https://www.oecd.org/en/publications/systems-approaches-to-public-sector-challenges_9789264279865-en.html
- National Academies, *A Framework for K-12 Science Education*: https://nap.nationalacademies.org/catalog/13165/a-framework-for-k-12-science-education-practices-crosscutting-concepts
- National Academies, *A Framework for Integrating Data, Models, and Computational Thinking in the Elementary Grades*: https://nap.nationalacademies.org/catalog/26891/a-framework-for-integrating-data-models-and-computational-thinking-in-the
- These sources inform design principles. They do not establish that R40 has been independently validated or that a tutor-generated model proves real-world causation.

## Validation and acceptance
- CI validates the unified R37/R38/R39/R40 prompt, all prior classifiers, R40 intent-plus-complexity matching, conditional prompt selection, bounded budget precedence, state parser and platform safeguards.
- Deployment verification checks preview and production function status, JWT verification and identical deployed source hashes.
- Authenticated browser acceptance, representative learner task trials, provider load testing and real learner evaluation remain separate acceptance activities.
- No learner session or paid provider request is run as part of implementation.
