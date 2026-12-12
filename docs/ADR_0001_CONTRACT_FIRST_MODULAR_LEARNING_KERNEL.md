# ADR-0001: Contract-first modular learning kernel

- **Status:** Accepted for incremental implementation
- **Date:** 13 December 2026
- **Decision owners:** Platform architecture, learning science, privacy/security and AI quality

## Context

Einstein Minds has a working browser application, a substantial Ask Einstein Tutor and an established Supabase backend. The current app is not yet a multi-tenant institutional platform. Its Tutor emits structured lesson state, while long-lived learner evidence and the R42 consent/evidence pipeline remain explicitly disabled. Rebuilding the product as microservices or enabling learner-record writes before authority and consent are proven would add cost and production risk before the first institutional workflow is demonstrated.

## Decision

1. Evolve the existing application as a **modular monolith** with bounded contracts.
2. Establish versioned domain-pack and learning-evidence interchange schemas before connecting domain modules or persistent evidence storage.
3. Keep the model gateway subordinate to deterministic policy, permissions and validators.
4. Treat observations, assessments, inferences and attestations as different types.
5. Preserve the current Tutor contracts, provider routing, user auth, quota and release safeguards.
6. Keep R42 learner-record access disabled until its authority, consent, retention, export, correction, deletion, RLS and authenticated end-to-end tests are complete.
7. Do not introduce a production database migration in this ADR.

## Consequences

**Positive**
- New subjects can be reviewed and versioned without changing the common learner identity/event envelope.
- Institutional standards adapters can map into stable internal references.
- Evidence provenance and approval requirements become testable.
- The existing production app remains intact while the platform contracts mature.

**Trade-offs**
- The contract is not yet consumed by live Tutor requests or production database writes.
- Actual English and mathematics packs still need reviewed content, assessment methods, licences and domain-expert sign-off.
- A later storage migration must explicitly map this interchange contract to the R42 proposal rather than silently creating a second event model.

## Rejected alternatives

- **Rewrite as microservices now:** rejected because the present load and team boundaries do not justify the operational complexity.
- **Create tenant/evidence tables immediately:** rejected because there is not yet a verified tenant authority model or production-approved consent lifecycle.
- **Treat the LLM prompt as the domain pack:** rejected because prompts alone cannot provide stable IDs, versioned mappings, rights, graph integrity, evaluation gates or independent release approval.

## Exit criteria

- Both canonical schemas exist and have stable identifiers.
- Deterministic validators reject malformed domain packs, prerequisite cycles, missing release gates, privacy violations and unsupported independence claims.
- CI runs the validator regression suite.
- No production database or R42 feature-flag state changes.
