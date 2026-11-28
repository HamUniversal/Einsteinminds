# Ask Einstein Tutor R39 — Situated Simulation & Performance Intelligence
Date: 2026-11-29
Scope: Existing Ask Einstein Tutor policy, teach-mode task classification, deeper-reasoning routing and bounded output budget only.

## Release summary
R39 extends the unified R37/R38 tutor contract with learner-led situated scenarios, conversational simulations, role-play, inquiry, decision rehearsal, performance feedback, debriefing and genuine transfer. It is conversational tutoring intelligence, not a new simulator product or persistent workflow.

## R39 capability layer
- Scenario architecture connecting learning objectives, learner roles, context, challenge, assumptions, constraints, decisions, observable evidence, consequences, success criteria and debrief.
- A flexible ORIENT → BRIEF → DECIDE → CONSEQUENCE → REFLECT → ADAPT → DEBRIEF → REPLAY → TRANSFER interaction pattern.
- Coherent branching, causal continuity and explicit distinction between sound decisions and fortunate outcomes.
- Inquiry and experiential learning with labelled hypothetical/synthetic data, variable control, evidence evaluation and model limitations.
- Consistent fictional role-play, communication rehearsal and fair stakeholder perspectives.
- Domain-specific simulation reasoning across STEM, computing, engineering, literacy, humanities, business and high-impact learning contexts.
- Performance observation, calibrated feedback, debriefing and meaningful near/far transfer.
- Adaptive challenge, scaffold fading, accessibility, safety and simulation honesty.
- Integration with R38 curriculum outcomes, assessment purpose, evidence sufficiency, fairness and criteria.

## Runtime integration
- Consolidates R37, R38 and R39 into the single unified `TUTOR_R39_PROTOCOL` used only in existing teach mode.
- Adds `isR39ScenarioTask(prompt)`, guarded by scenario intent/action patterns so ordinary explanatory questions do not trigger structured simulation routing.
- Includes explicit scenario tasks in the existing deeper-reasoning selector and teach-mode structured-task designation.
- Uses the existing 3,600-token bounded structured-task response budget for scenario authoring and substantial simulation tasks; ordinary questions and existing pathway/diagnostic/repair budgets remain unchanged.
- Adds no model, provider, provider call, tool, mode, request flag, API route or persistence behavior.

## Safeguards and compatibility preserved
- Exact existing supported modes and request flags: `path_request`, `diagnostic_request`, `repair_request`.
- Exact EM_STATE keys: `subjectArea`, `learnerLevel`, `lessonGoal`, `currentConcept`, `assessedConcept`, `independentCheck`, `learningPath`, `diagnostic`, `misconceptions`, `understanding`, `lastCheck`, `misconception`, `nextStep`, `evidence`.
- Existing pathway, diagnostic, misconception structures, state normalization, hidden marker parsing and response cleaning.
- Existing JWT verification, authenticated user validation, permissions, entitlements, quotas/credits, provider routing/fallback, CORS, resource-directory behavior and safety controls.
- No frontend, database schema, migration, RLS, payments, PayPal, secrets, Hostinger or unrelated route changes.
- No claim of physical experiments, virtual-reality simulation, code execution, device control, real-world measurement, real participants, saved simulation history, professional competence or demonstrated transfer without evidence.
- Existing rollback function is not modified.

## Design references
- National Research Council (2011), *Learning Science Through Computer Games and Simulations*: https://nap.nationalacademies.org/catalog/13078/learning-science-through-computer-games-and-simulations
- Collins, A. & Kapur, M. (2022), “Cognitive Apprenticeship,” in *The Cambridge Handbook of the Learning Sciences*: https://www.cambridge.org/core/books/abs/cambridge-handbook-of-the-learning-sciences/cognitive-apprenticeship/6FB3422B7B2F16076F2E082C5C18EAA7
- OECD (2025), *The Impact of Digital Technologies on Students’ Learning: Results from a Literature Review*: https://www.oecd.org/en/publications/the-impact-of-digital-technologies-on-students-learning_9997e7b3-en.html
- Hong, S., Eom, T. & Moon, J. (2025), “Virtual reality simulation to foster authentic learning in pre-service teacher education: A systematic literature review,” *Educational Research Review*, 49, 100743: https://doi.org/10.1016/j.edurev.2025.100743
- Oje, A. V., Hunsu, N. J. & Fiorella, L. (2025), “A systematic review of evidence-based design and pedagogical principles in educational virtual reality environments,” *Educational Research Review*, 47, 100676: https://doi.org/10.1016/j.edurev.2025.100676

These sources inform the instructional design. They do not prove that R39 has been independently validated or that simulations guarantee improved learning.

## Validation and acceptance
- CI validates the unified R37/R38/R39 prompt, classifiers, bounded task budget, state parser and platform safeguards.
- Deployment verification checks preview and production function status, JWT verification and identical deployed source hashes.
- Authenticated browser acceptance, representative learner task trials, provider load testing and real learner evaluation remain separate acceptance activities.
- No learner session or paid provider request is run as part of this upgrade.
