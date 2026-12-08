# Ask Einstein Tutor R52 — Adaptive Teaching Cadence

**Date:** 2026-12-09  
**Scope:** Existing Ask Einstein Tutor runtime only.  
**Branch:** `feature/ask-einstein-tutor-r52-adaptive-cadence-20261209`  
**Production status:** Not deployed.

## Objective

R52 refines the existing R37–R50 tutoring system to make lesson pacing feel more natural. It addresses the risk of over-fragmenting explanations into unnecessary micro-turns while preserving learner agency and the strict unanswered-check protections.

## Changes

- Added a compact, Tutor-only R52 adaptive-cadence runtime.
- Treats one connected idea as a coherent learning unit rather than a single sentence or micro-operation.
- Explicitly distinguishes direct answers, complete worked solutions, guided practice, and adaptive responses.
- Preserves the R48 rule: when guided practice uses a check, it contains one unanswered question with one response target.
- Makes complete worked solutions eligible for a bounded 2,400-token output budget; existing role-play, curriculum, scenario, pathway, diagnostic, complex-problem, and self-regulated-learning budgets retain their existing precedence.
- Preserves R37–R50, the EM_STATE contract, assessment provenance, quotas, authentication, safety, privacy, API shapes, and persistence behavior.
- Kept `agent/index.ts` and `agent-tutor-preview/index.ts` byte-identical.

## Files changed

- `supabase/functions/agent/index.ts`
- `supabase/functions/agent-tutor-preview/index.ts`
- `scripts/validate-tutor.mjs`
- `.github/workflows/validate-release.yml`
- `docs/ASK_EINSTEIN_TUTOR_R52_2026-12-09.md`

## Validation

The Tutor validator now asserts that the R52 runtime is present, compact, injected only into Tutor mode, preserves the existing request-style resolver, and enables the bounded worked-solution output budget. The full release workflow must pass before this branch is eligible for production consideration. Static source validation does not replace live learner acceptance testing.

## Isolation

No homepage, branding, navigation, Explore Knowledge, resource network, notifications, settings, authentication UI, billing, other routes, database schema, or production deployment changes are included.