# Universal Learning Kernel Contract v1.0

**Status:** Versioned schemas and deterministic validators exist; R42 consent and tenant-authority primitives are isolated-staging only. The next source-only branch adds tenant-specific disclosure, Tutor policy provenance and Universal preflight, but it is not deployed or wired to protected learner-data routes.  
**Date:** 13 December 2026  
**Architecture reference:** *Einstein Minds Universal Learning Infrastructure Blueprint v3.0*  
**Product baseline:** *Einstein Minds MVP Specification Book v2.0*

## 1. Purpose

This is the first executable contract boundary for the Universal Learning Infrastructure architecture. It formalizes two objects that every future domain module and evidence integration must agree on:

1. A **domain pack**: a versioned, reviewed bundle of competencies, prerequisite relationships, instructional policy, assessment methods, content-rights metadata, safety profile and evaluation evidence.
2. A **learning evidence event**: a minimal, purpose-authorized, provenance-rich record of an observation, assessment, inference or attestation.

These contracts are platform interfaces, not a claim that an English curriculum pack, a portable learner record, a credential issuer or a multi-tenant institution service is already in production.

## 2. Current production baseline verified for this implementation

The repository baseline is GitHub `main` at `7af4a9eb924f4545458004eaa609e3f5862279ab`.

A read-only audit of the connected Einstein Minds Supabase project found:

- 17 application tables across `public` and `private`; all 17 have RLS enabled.
- Existing tables cover profiles, resource categories/resources/category links/source metadata, resource verification/outbound activity, user workspace state, institutional access requests, billing/entitlements, contribution workflows and daily Ask usage.
- There is no deployed canonical tenant registry, domain-pack registry or learning-evidence event table.
- The production database reports 15 applied migrations. The R42 learning-record SQL remains in the repository as a proposal, not an applied production migration.
- Ten production Edge Functions were reported active. `agent` was v86 and `agent-tutor-preview` v74; both had JWT verification enabled and the same deployed source fingerprint at audit time.
- The root browser app still explicitly sets `EM_R42_LEARNING_RECORDS_ENABLED = false`.

The current app is therefore an individual learner experience with useful resource, account and Tutor functionality. It is not yet an institutional multi-tenant learning-record platform. A user-workspace row or institutional-access request is not an institution tenant or roster authority.

## 3. Boundary and compatibility rules

- Keep the current application as a modular monolith. Do not split it into microservices to satisfy this contract.
- Keep PostgreSQL/Supabase as the transactional store. Storage and integration adapters remain behind explicit interfaces.
- Keep the existing Tutor `EM_STATE`, response lifecycle, quota, provider routing, user authorization and R42 consent gates intact.
- Do not write learner evidence, enable R42, create a new database table, or expose a new Data API endpoint as part of this contract release.
- Do not treat a model-generated `independentCheck` value as proof of independence.
- A schema-valid pack is not automatically safe, licensed, curriculum-aligned, efficacious or ready for a pilot.
- Keep official-framework mappings distinct from internal competency IDs and preserve framework identifiers and source versions.
- Breaking contract changes require a new major schema version and an explicit adapter / migration plan. Additive optional fields may use a minor contract revision only after compatibility tests.

## 4. Domain-pack contract

The canonical JSON Schema is `schemas/learning-domain-pack-v1.schema.json`. The deterministic validator is `supabase/functions/_shared/universal-learning-contracts.mjs`.

A domain pack must identify:

- Stable `packId` and semantic `packVersion`.
- Subject area, intended learning contexts and language tags.
- Versioned framework descriptors, authority type, source URL where applicable, and a licence statement.
- Stable competency IDs, learning objectives, prerequisite IDs, assessment methods, instructional strategies and explicit framework crosswalks with mapping confidence.
- Content-rights status and reviewed source references.
- A versioned instructional policy and answer policy.
- A safety review state, age-appropriateness decision, external-resource policy and prohibited capabilities.
- An evaluation suite and named governance approvals.

### Lifecycle

| State | Meaning | Gate |
|---|---|---|
| `draft` | Engineering/content authoring | Structure, stable identifiers and graph validity |
| `review` | Awaiting expert review | Competency, assessment, content-rights, safety and policy review |
| `pilot` | Approved for a bounded, controlled pilot | Cleared content rights, approved safety review, passing evaluation suite and domain/learning-science/content/safety approvals |
| `production` | Approved for production use | All pilot gates plus platform-architecture and AI-quality approvals |
| `retired` | No longer available for new assignments | Preserve historical version references for interpretation |

The validator rejects unknown prerequisites, duplicate competency IDs, duplicate framework/version pairs, mappings to undeclared frameworks, and cycles in the prerequisite graph. A pilot or production pack cannot pass merely because it has a valid JSON shape.

### Domain expansion rule

The initial commercial wedge remains the v2 Grades 3–5 English reading-comprehension and academic-vocabulary pilot with a thin adult ESL A2 slice. Mathematics remains a narrow cross-domain architecture test. The contract does not create or publish either pack; actual content, CEFR/other framework mappings, licences, assessment rubrics, accessibility and safety approvals must be supplied and reviewed before a pack can move beyond draft/review.

## 5. Learning evidence event contract

The canonical JSON Schema is `schemas/learning-evidence-event-v1.schema.json`. The deterministic validator is `validateLearningEvidenceEvent` in the shared contract module.

The event envelope supports four distinct types:

| Type | Represents | Must not be confused with |
|---|---|---|
| `observation` | A captured learner action/result | A judgement about overall mastery |
| `assessment` | A named method/rubric applied to an observation | An issuer-backed credential |
| `inference` | An algorithmic estimate based on identified prior events | An observed fact or calibrated score by default |
| `attestation` | An authorised issuer's recognition | An AI-generated recommendation |

All events require a pseudonymous learner reference, event time, versioned domain-pack reference, one or more competency references, provenance and an opaque reference to the applicable purpose/authority decision.

An assessment event records outcome, support level, independence classification and its basis. Independent evidence is rejected unless the event declares both a trusted basis and `supportLevel = none`. An inference must cite one or more evidence-event references and identify its algorithm/version and confidence. An attestation identifies its issuer, criteria and verification status.

Direct identifiers and raw learner content are not fields in this general event envelope. If a future use case truly requires a work sample or response artifact, it must live in a separately protected object boundary and be referenced through an authorized opaque object reference.

## 6. Contract validation

Run:

```bash
node scripts/test-universal-learning-contracts.mjs
```

The regression suite covers:

- Schema identity/version.
- Valid draft, pilot and production domain packs.
- Unknown prerequisites, cycles and duplicate competency IDs.
- Unregistered framework mappings.
- Content-rights, safety, evaluation and approval release gates.
- Valid assessment, inference and attestation events.
- Raw learner-text rejection.
- Independence/support conflicts.
- Domain-pack version/provenance mismatches.
- Missing purpose/authority references.

The release workflow runs the same regression suite and the release validator checks that the canonical schemas and shared contract module are present.

## 7. Explicitly not implemented in this milestone

- No production database migration or table creation.
- No tenant registry, tenant membership model, role/authority schema or roster synchronization.
- No new evidence capture from Ask Einstein.
- No learner-record reads, writes, export, deletion or retention workflow.
- No consent notice, age/eligibility verification or guardian flow.
- No CASE/LTI/OneRoster/Caliper/credential adapter.
- No published English or mathematics domain pack.
- No change to the production R42 feature flag.

The current R42 SQL, consent proposal and evidence-provenance work remain separate candidate implementations. Before storage is introduced, the platform must reconcile the interchange event contract with the R42 storage/event shape through a documented adapter and review tenant authority, consent, RLS, retention, export, correction, deletion and audit semantics end to end.

## 8. Next implementation sequence

**Completed as source-only drafts — 13 December 2026:**

1. English reading and academic vocabulary: `domain-packs/english-reading-vocabulary/0.1.0.json` contains 60 original competency records (Grades 3–5 plus six conditional adult ESL A2 candidates). It remains draft-only: framework mappings are unreviewed, rights are pending, safety is not reviewed, evaluation has not run, and no governance approvals are recorded.
2. Mathematics fractions: `domain-packs/math-fractions-technical-benchmark/0.1.0.json` contains nine narrow competency records to test cross-domain contract portability. It has no external framework mappings and remains draft-only with rights, safety, evaluation and governance gates open.

**Completed as source-only architecture contracts — 13 December 2026:**

3. Institutional tenancy and authority: versioned tenant-registry, role-grant and learner-relationship contracts plus a least-privilege authority model. They are source-only and are not deployed or enforced by the application.
4. Data governance: a machine-readable 11-flow inventory distinguishes production-current, R42 staging-only, repository source-only and not-implemented flows. Retention durations remain unapproved/unverified where no authoritative schedule was found.
5. R42 interoperability: the field-level mapping is documented. Isolated staging has immutable per-event collection-consent provenance and a service-only tenant-authority primitive. A new source-only branch adds a separate tenant-specific disclosure ledger, approved-notice retrieval, purpose-specific learner pseudonyms, reviewed pack/crosswalk registries, exact Tutor policy provenance at assessment issuance, a JWT-verified disclosure/preflight Edge Function and negative-path CI. None of this new disclosure/resolver layer is deployed to hosted staging. All 18 current staging evidence rows remain held for universal projection.

**Next execution gates:**

6. Define and approve policy ownership, identity verification, tenant closure, guardian authority, jurisdiction and the retention schedule with the responsible stakeholders.
7. Implement tenant registry, verified grant provisioning and RLS boundaries only in an isolated environment; prove negative tenant-isolation, expiry/revocation, multiple-membership and service-principal tests with synthetic identities.
8. Canonical evidence schema v1.1.0 and the source-only R42 adapter preflight exist. The next source-only branch now separates collection consent from exact-tenant disclosure, requires a current learner-scope disclosure capability, presents the approved notice before grant, captures Tutor policy version/reference/execution provenance at assessment issuance, and resolves only a unique reviewed competency crosswalk in an effective published pack. Complete full request-time authorization on learning-record, Tutor, workspace, review and export routes only after local CI, policy/privacy review and an isolated-staging release decision. Preserve v1.0.0 compatibility and never infer missing mappings or silently discard tenant, pack, competency, provenance, purpose or assessment fields.
9. Run the consent and evidence pipeline in isolated staging with withdrawal, export, correction, deletion and backup-expiry drills.
10. Only then propose a separately reviewed, opt-in production release. Production R42 collection remains disabled until that release is independently authorized and all required gates pass.

Both domain packs, the tenant/role/relationship contracts and the data-flow register are engineering artifacts, not proof of curriculum approval, legal compliance, institutional authorization, retention approval, assessment validity, safety approval, learner efficacy or production readiness.

**North-star rule:** one shared kernel, many reviewed domain packs; evidence before inference; policy before prompt; interoperability instead of replacement.
