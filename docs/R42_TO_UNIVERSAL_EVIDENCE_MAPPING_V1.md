# R42 to Universal Learning Evidence Mapping v1

**Status:** Read-only field mapping and gap assessment; the separate R42 consent-link migration is staging-only, and no universal adapter is implemented.  
**Version:** 1.0.0  
**Date:** 13 December 2026  
**Sources:** `schemas/learning-evidence-event-v1.schema.json`, `supabase/r42/learning_evidence_events.sql`, R42 shared evidence helper and assessment RPCs.

## 1. Decision

The canonical Universal Learning Evidence v1 envelope and the current R42 event row are **not losslessly interchangeable**. Do not serialize an R42 row as a canonical event by guessing a tenant, curriculum pack, competency, assessment method, consent reference or policy version.

Keep the R42 event row as its own versioned source record. A future adapter may emit a canonical projection only when every required canonical field has an authoritative source and the mapping is reviewed. The R42 consent-link change is limited to isolated staging and does not authorize production collection. Unmappable events must be held/quarantined or represented through an explicitly approved canonical extension—not silently dropped or falsely completed.

## 2. Field mapping

| Canonical v1 field | Candidate R42 source | Mapping decision |
|---|---|---|
| `eventId` | `learning_evidence_events.id` | Direct UUID candidate; preserve the R42 ID as the event identity |
| `learnerRef` | `user_id` | **Transform required.** Do not expose raw Auth UUID. Create a purpose-specific opaque/pseudonymous reference with documented keying, tenant namespace and rotation rules |
| `tenantRef` | None | **Missing blocker.** R42 is user-owned/self-consent and has no institutional tenant reference |
| `occurredAt` | `occurred_at` | Direct timestamp candidate; use server-authored value |
| `sessionRef` | `thread_id` | Not direct. A conversation thread is not automatically a bounded learning session. Define semantics first or omit |
| `domainPackRef` | None | **Missing blocker.** `subject_area` does not identify a reviewed pack or exact pack version |
| `competencyRefs` | `concept_key`, `concept` | **Mapping required.** These are local concept labels/keys, not framework IDs or reviewed competency IDs. Use an approved versioned crosswalk; never relabel a concept as CASE/CCSS/CEFR |
| `activityRef` | `path_id`, `assessment_key`, `context_key` | Not direct. A path ID and fingerprints do not establish a stable activity ID/version |
| `eventType` | `event_type` | Map only through an explicit event taxonomy. R42 values such as `check_assessed` can at most be represented as an observation unless a real assessment method/version and assessor metadata exist |
| `observation.outcome` | `outcome` | Direct for the current allowlisted values `correct`, `partial`, `incorrect` |
| `observation.supportLevel` | `support_level` | Direct after checking the canonical enum version |
| `observation.independence` | `independence` | Direct after checking the canonical enum version |
| `observation.independenceBasis` | `independence_basis` | **Enum gap.** R42 allows `tutor_model_assessment`, which canonical v1 does not. Do not relabel it as `server_assessment_lifecycle`; extend the contract or map to an explicitly approved unknown state |
| `assessment` | `assessment_key` | **Missing method metadata.** A hash is not a method ID/version, assessor type or review status |
| `inference` / `attestation` | No direct R42 equivalent | Do not manufacture inference or credential/attestation events from a Tutor response or mastery projection |
| `provenance.source` | `source` | Map via explicit table (for example `tutor_check` to `tutor`); preserve original R42 source |
| `provenance.policyVersion` | No direct field | **Missing blocker.** A Tutor policy version must be captured from the authoritative server execution, not inferred from today's code |
| `provenance.domainPackVersion` | No direct field | **Missing blocker.** Never substitute R42 integer `schema_version` |
| `provenance.correlationRef` | `attempt_key` | Possible only after semantics are specified. It is a per-user idempotency key, not automatically a correlation ID |
| `purposeScope.purposeId` | Consent purpose | Candidate direct value: `longitudinal_learning_evidence` |
| `purposeScope.decisionRef` | `learning_evidence_events.consent_event_id` (immutable event-level FK); originally `learning_assessment_sessions.consent_event_id` | **R42 staging gap addressed.** New staging evidence events persist the exact consent decision ID captured by their assessment, enforced by a composite FK to `(consent_event_id, user_id)`. This removes dependence on a later join to the mutable current session. The universal envelope still needs an approved mapping to its canonical purpose-decision field; no adapter is implemented |
| `purposeScope.policyVersion` | Consent policy | Candidate value `r42-learning-record-v1`, but persist the actual decision reference with each evidence event |
| Direct learner answer / raw content | No canonical field | Keep out of the general event envelope. Use a separately protected artifact reference only if separately approved |

## 3. Required changes before a lossless adapter

1. **Consent provenance:** R42 staging adds `learning_evidence_events.consent_event_id`, linked to the consent ledger with a same-user composite foreign key and checked during idempotent completion. The incremental migration backfills a legacy event only when the append-only ledger contains exactly one prior decision for that same learner and that decision is a qualifying self-grant for the required purpose and policies. Multiple, missing, cross-user, later or non-qualifying decisions cause a rollback; the mutable assessment session is never used to infer history. The canonical adapter must still map this field to `purposeScope.decisionRef` under a reviewed contract version.
2. **Tenant authority:** do not backfill a tenant from email domain, institutional request, workspace or thread. Add an explicit verified learner-to-tenant relationship and tenant scope only when institutional membership is actually established.
3. **Learner pseudonyms:** define a purpose-specific opaque learner reference. Keep the Auth UUID inside the protected identity map; use a keyed transform with key version, scope and rotation plan for exports/integrations.
4. **Competency mapping:** establish a reviewed crosswalk from R42 subject/concept keys to a precise domain-pack version and competency ID. Current English and mathematics artifacts are drafts and cannot serve as production mappings.
5. **Policy provenance:** stamp the exact Tutor/evidence policy version and source policy decision when the event is generated. Do not infer from the current Agent version or deployment documentation.
6. **Assessment semantics:** decide whether each R42 event is an observation or a formally described assessment. Only populate the canonical `assessment` object when the method, version, assessor and review status exist.
7. **Enum compatibility:** reconcile `tutor_model_assessment` and any future values through a contract-version change or explicit reviewed transformation. Never silently relabel the basis.
8. **Idempotency/versioning:** keep R42 `attempt_key`, R42 integer `schema_version`, canonical `schemaVersion` and adapter version as separate concepts. Test retries and round-trip compatibility.
9. **Corrections/deletion:** define how corrections supersede events, how projections are rebuilt, and how deletion propagates without corrupting consent/audit history.

## 4. Safe adapter behavior

- Validate the source R42 row and its current consent/eligibility state server-side.
- Resolve all mapping references from versioned, reviewed registries.
- Generate only a pseudonymous learner reference.
- Require an immutable, event-specific purpose decision reference.
- Reject or quarantine records with missing tenant, pack, competency, consent or policy provenance when those fields are required by the selected canonical contract.
- Emit the canonical envelope with an explicit adapter version and source references.
- Preserve the original R42 row and its schema version; do not overwrite it with the projection.
- Re-run deterministic validation and tenant-isolation tests for every adapter release.

## 5. Release disposition

The adapter is **not implemented**. This document identifies blockers; it does not authorize a database change, learner-record write, tenant import, institutional sharing, consent change or production release. R42 collection remains disabled in production.
