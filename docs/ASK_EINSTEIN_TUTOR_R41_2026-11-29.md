# Ask Einstein Tutor R41 — Universal Learning Design & Self-Regulated Mastery Intelligence

Date: 2026-11-29

## Release objective

Advance the existing Ask Einstein tutor with more inclusive, cognitive-load-aware teaching and practical learner self-regulation support. R41 is additive to the validated R37–R40.1.2 capabilities. It does not introduce a new product surface or change the learning-record contract.

## New instructional capabilities

- **Cognitive-load-aware teaching:** chunk complex material, identify only blocking prerequisites, move between concrete and abstract representations deliberately, use worked examples selectively, and fade scaffolding when evidence warrants it.
- **Universal design and accessibility:** use the most useful representation for the task, respect learner-supplied access preferences and accommodations, offer flexible demonstrations of understanding, and avoid inferring disability or neurodivergence.
- **Language- and literacy-responsive instruction:** use the learner's chosen language, provide bilingual bridges when requested, distinguish conceptual knowledge from language form, and accept valid dialects and equivalent expression.
- **Self-regulation and executive-function coaching:** when requested, support task initiation, prioritization, planning, focus strategies, working-memory supports, manageable task breakdown, progress checks and learner-owned reflection. This remains educational coaching—not diagnosis or therapy.
- **Learner agency:** use meaningful choices sparingly, avoid choice overload and pressure, and measure progress by demonstrated capability rather than engagement, streaks or volume.

## Runtime architecture upgrade

The full R37–R40.1.2 master policy remains in source as the canonical reference. The live Teach runtime assembles a compact R37 adaptive-learning core and R41 universal-learning policy, then adds only the task overlays required by the current request:

- R37 dedicated pathway authoring, diagnostic and misconception-repair policies (only when their explicit request flags are active)
- R38 curriculum and assessment design/marking
- R39 situated simulation
- R39 role-play, including exact exchange counting and automatic debrief after the Nth learner answer
- R40 systems thinking and complex problem-solving
- R41 study-strategy and self-regulation coaching

This avoids transmitting the entire historical master prompt on every tutoring request. Structured learning tasks use bounded recent history (six messages at 1,250 characters each); role-play retains its dedicated eight-message, 1,000-character continuity window. Task-specific output budgets are reduced proportionately to protect provider capacity while retaining enough room for substantive deliverables.

## Preserved contracts

- All existing tutoring modes, request flags, API response shape, provider routing and resource/document behavior.
- The exact 14 existing EM_STATE keys and existing learningPath, diagnostic and misconceptions object shapes.
- Existing user authentication, JWT verification, ownership checks, entitlement and quota enforcement, CORS, state normalization and response cleaning.
- R37 adaptive cognition, R38 evidence-aligned assessment, R39 simulation/role-play, R40 systems reasoning, and R40.1.1 rubric/debrief corrections.
- No database schema, migrations, RLS policies, new endpoints, providers, frontend, new persistent state or extra provider calls.
- Production and preview JWT verification remain enabled. The rollback function is not modified.

## Validation

The release validator checks required R41 policy sections and compact-runtime size limits, task-overlay routing, self-regulation classifier fixtures, role-play history continuity, structured history bounds, output budgets, prior R37–R40 rules and security/state invariants. GitHub Actions must pass before deployment. Static validation is not a substitute for independent browser acceptance testing.

## Deployment plan

1. Merge only after the R41 CI checks pass.
2. Deploy the exact merged Edge Function source to the preview function and verify its source hash and JWT setting.
3. Deploy the identical source to production only after preview verification.
4. Confirm the rollback function remains unchanged.
