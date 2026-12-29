# Tutor staging capacity guard deployment — 29 December 2026

## Acceptance deployment

- Project: isolated Einstein Minds Acceptance (`vtxgzbpywzfsxuqrbcfn`).
- Function: `agent-tutor-curriculum-preview-staging`.
- Deployed version: **v8**, ACTIVE, `verify_jwt=true`.
- Bundle SHA-256: `13add1dd113117f058696f049987e9a1953fd2b0529fa9c6275d6eacc9c7fe5f`.
- All 11 existing function files were retained; the only additional runtime file is `_shared/tutor-capacity-fallback.mjs`.
- Deployed source read-back confirms directional 120B-to-20B capacity fallback and one retry only where Groq `Retry-After` is explicit and at most two seconds.

## Validation

- Exact-head release CI run #3248 passed 120 steps.
- The previous hosted Acceptance Tutor/MCP smoke #475 passed before v8 deployment.
- Hosted Acceptance Tutor/MCP smoke #476 passed all 11 steps on commit `06d6c4362d507458678fe7d13c7ec2f7e663ae39` after the v8 deployment: https://github.com/HamUniversal/Einsteinminds/actions/runs/52522868081. The live synthetic JWT/selection guards and MCP catalogue checks passed, and the synthetic Auth user cleanup was verified.

## Safety

Acceptance only. Production Tutor/Agent functions, prompts, provider settings, learner data, quotas and traffic are unchanged. JWT verification remains enabled.
