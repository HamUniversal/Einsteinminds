# Ask Einstein Tutor R40.1 — Targeted Quality Refinement

Date: 2026-11-29

## Purpose
Refine the existing unified R37–R40 tutor in response to the first independent production acceptance cycle. This is not a new tutor architecture or frontend feature.

## Scope
- R38 rubric quality: use a concise four-level analytic rubric with criterion-specific observable descriptors when the learning outcome warrants it; preserve binary checklists for dichotomous tasks.
- R39 role-play: define one exchange as one learner contribution plus one corresponding in-character assistant response; deliver the requested debrief automatically after the Nth completed exchange.
- R40 intervention design: require meaningfully distinct alternatives, transparent comparisons, proportionate reversible pilots, baseline evidence, indicators, safeguards and stop/adjust conditions.
- R40 transfer: transfer abstract systems reasoning while rebuilding domain-specific components, mechanisms, hypotheses and evidence.
- R40 routing: include explicit apply/transfer intent in the existing complex-problem classifier, gated by complexity and substantial context.

## Platform protections
Preserve the complete unified R37–R40 policy, existing modes and request flags, all 14 EM_STATE keys, authentication/JWT, user ownership, quota/entitlement enforcement, provider selection/fallback, CORS, resource directory, response cleaning and existing token budget precedence. No schema, migration, RLS, endpoint, frontend or persistent state changes.

## Validation
The tutor validator checks the new prompt sections, exchange-count/debrief contract, rubric descriptors, intervention/pilot and transfer requirements. It also extracts the actual R40 classifier regexes and checks representative cross-domain, intervention and simple-definition fixtures.

## Acceptance follow-up
Tiny Fish should retest cases 04, 07, 09 and 10 after deployment. Case 06 may be used as a brief R39 simulation regression check. Static source validation is not a substitute for live tutor behavior.