# R42 to Universal Learning Evidence Mapping v1

**Status:** Field mapping plus a source-only fail-closed adapter preflight; R42 consent provenance and tenant authority remain staging-only, and no learner-record runtime adapter is deployed.  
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


## 6. Source-only adapter preflight v0.1.0

A pure, non-persisting adapter preflight now exists at `supabase/functions/_shared/r42-universal-evidence-adapter.mjs`. It is not imported by the production Agent, the staging `learning-record` Edge Function, or any learner request path. It has no database client, network access, write operation, or identity/authority resolver of its own.

The preflight emits a canonical observation only when the caller supplies trusted, server-resolved evidence for every required boundary:

- The source event is a supported R42 Tutor check and has a valid event ID, event time and event-level consent reference.
- The exact same-user consent decision is still the latest grant, eligibility is currently verified, the purpose matches and consent predates the event.
- A purpose-specific opaque learner reference is active and bound to the same Auth subject; the raw Auth UUID is never emitted.
- A current allow decision binds that same learner to an exact tenant, opaque authority reference and decision reference.
- The domain pack has passed the existing pilot/production release validator; the reviewed concept-to-competency crosswalk is approved, effective for the event and points to a declared competency/framework mapping.
- The exact Tutor policy version/reference and event execution trace are supplied by trusted server execution metadata.
- The canonical event passes the universal evidence validator.

The adapter deliberately does not map `thread_id` to a learning session, `attempt_key` to a correlation reference, an assessment fingerprint to an assessment method, or local concept text to a competency. It emits `observation`, not `assessment`; it does not create inferences or attestations. An R42 `tutor_model_assessment` independence basis is held because canonical v1 does not provide an equivalent trusted basis.

Canonical evidence schema v1.1.0 adds required opaque `provenance.policyRef` and `purposeScope.policyRef` while retaining the canonical semantic `policyVersion` fields. Existing v1.0.0 events remain accepted unchanged. This preserves the exact source policy identity (for example, `r42-learning-record-v1`) instead of fabricating a semver value.

The adapter returns `held` with stable reason codes and no event whenever a mapping is missing, mismatched, unreviewed, not effective or invalid. A synthetic complete fixture proves the positive path; negative fixtures cover missing authority, mismatched consent, draft packs, unreviewed crosswalks, unsupported independence provenance and unsupported source event types.

**Current disposition:** the 18 existing staging evidence rows remain held for universal projection until the missing tenant membership/authority, purpose-specific learner pseudonym, reviewed released domain pack/crosswalk and exact Tutor policy provenance are actually established. No synthetic mapping is applied to those records. This source-only preflight does not authorize a learner-data write, institutional sharing, a pilot, a production deployment or activation of the R42 production flag.
## 7. Tenant-specific disclosure and resolver increment (source-only)

The next implementation branch adds a source-only, fail-closed boundary between learner-owned R42 evidence and a possible institution-scoped Universal projection. It does **not** make current learner evidence available to an institution.

The authorization conditions are deliberately independent:

1. The learner's current, same-subject collection consent for longitudinal learning evidence must remain valid and prior to the source evidence.
2. The learner must have a current, explicit disclosure grant for the exact tenant, based on the exact approved notice text, policy reference, policy version and notice hash shown by the disclosure service. A newer withdrawal or changed notice invalidates the prior grant for subsequent projections; a grant made after an evidence event is not retroactive.
3. The learner must hold a current, verified tenant role grant scoped to a purpose-specific pseudonym unique to that learner and that tenant, with the learning.evidence.disclose.tenant capability. Different institutions receive different pseudonyms for the same account, preventing cross-institution correlation by identifier. Each source event also receives a stable random canonical event UUID per tenant; the original event UUID stays private, the identifier is stable within one institution and differs across institutions. The Tutor execution correlation reference is pseudonymized through the same tenant-specific mapping, so the global Tutor trace cannot be used to correlate institutions either.
4. The event must have exact Tutor policy version/reference/execution provenance captured at assessment issuance and copied to the immutable provenance table when the evidence event is appended.
5. The source concept must resolve to exactly one approved, effective crosswalk in a published domain pack, and the framework mapping must exist in that pack's actual competency manifest.

The new JWT-verified learning-evidence-disclosure Edge Function is source-only. Its interface provides retrieval of the approved notice, status, learner grant/withdrawal, and a read-only Universal evidence preflight. It derives the subject from a validated bearer JWT; no request body may choose another learner. A prepared canonical event is returned only after the adapter validates every independent proof. The endpoint does not write a Universal projection or deliver it to a school, educator or external system.

The local CI path uses only synthetic users, tenant and registry fixtures in disposable Supabase. It verifies policy notice retrieval before grant, distinct per-tenant learner pseudonyms and stable but non-correlatable per-tenant event UUIDs, explicit tenant scope, exact Tutor policy stamping, pack/crosswalk resolution, source-event subject isolation, and withdrawal blocking subsequent preflight. It does not seed the hosted staging project or production.

**Current disposition remains unchanged:** all 18 existing R42 staging evidence events remain held for Universal projection. This branch does not retrospectively add Tutor policy provenance, tenant membership, tenant-specific purpose pseudonyms, domain mappings or tenant disclosure to historical records. The resolver, disclosure tables and Edge Function have not been deployed to hosted staging or production. Existing learning-record, Ask Einstein/Tutor, workspace and export routes are still not wired through end-to-end tenant authorization. Production R42 remains disabled.

**Next release gates:** pass the full local Supabase/Auth/JWT CI suite; separately review and approve policy content, registry population, identity/key management and retention rules; integrate and test request-time authorization at every protected read/write/review/export route; run cross-tenant, revocation, expiry, multiple-membership, deletion and backup tests; then request explicit staging and production release decisions. Until those gates pass, this is an engineering preflight—not institutional data sharing or tenant isolation certification.
## 8. Educator assigned-learner read boundary (source-only)

A separate `tenant-learning-evidence` Edge Function now provides the first institution-facing read boundary. It does not reuse the learner's self-service record endpoint and does not expose the learner's Auth ID, original source-event UUID, Tutor thread, raw concept text or hidden/held-event reasons.

Every request is bound to the caller's verified JWT and an exact tenant + purpose-specific learner pseudonym. Before resolving any source event, a service-only RPC checks that the educator currently holds `learning.evidence.read.assigned` for that exact learner scope in that exact tenant. The function then independently verifies the learner's current collection consent and eligibility, the tenant-specific disclosure grant and notice integrity, the learner's own tenant-scoped disclosure authority, the event-time Tutor provenance, and the reviewed published domain-pack/crosswalk mapping. Only validated canonical v1.1 events are returned.

The route deliberately does not enumerate learners, rosters or source records. An unassigned or cross-tenant learner reference returns a generic unavailable response; an assigned educator receives an empty result when the learner has not shared records or has withdrawn disclosure. Withdrawal therefore blocks subsequent educator reads even while the educator's separate assignment remains active. Each request is bounded to at most 50 source-event candidates and returns only validated shareable items; pagination, class-wide rosters, batch reads, educator review and export are intentionally outside this first increment.

Local CI now exercises an educator with a valid exact-learner grant, an unassigned caller, a valid canonical record, a first-tenant educator attempting a different tenant, and a post-withdrawal educator read. These fixtures exist only in disposable local Supabase.

**Limit:** this is a new server-side route, not yet wired into an educator-facing UI, roster integration, gradebook, review workflow or export feature. No existing learner-private route is being converted into an institution-facing route. It remains source-only and undeployed to hosted staging or production.

## 9. Hosted R42 staging deployment record — 19 December 2026

**Disposition:** the disclosure resolver and assigned-educator read boundary have now been deployed to the isolated R42 staging project only. This supersedes the earlier source-only / not-yet-hosted statements in Sections 7–8. It does not change the production release boundary.

### Applied staging migrations

| Migration version | Name | Result |
|---|---|---|
| `20261218191725` | `r42_universal_evidence_disclosure_resolver_v1` | Applied successfully to R42 staging |
| `20261218191726` | `r42_tenant_assigned_evidence_read_v1` | Applied successfully to R42 staging |

### Deployed staging Edge Functions

| Function | Version | Status | JWT verification |
|---|---:|---|---|
| `agent` | 39 | ACTIVE | enabled |
| `agent-tutor-preview` | 34 | ACTIVE | enabled |
| `learning-evidence-disclosure` | 1 | ACTIVE | enabled |
| `tenant-learning-evidence` | 1 | ACTIVE | enabled |

The staging `agent` and `agent-tutor-preview` bundles have the same source hash:
`7ae4f67496a20d813cabaf6bc04e7ff74e2b437b3b640222803a9111d57da835`.
Both contain the R52 assessment-policy provenance call to `issue_learning_assessment_v2`.

### Staging authorization verification

- All seven new private evidence tables have RLS enabled.
- The `private` schema grants usage only to `service_role`; neither `anon` nor `authenticated` has schema usage or table access.
- The new disclosure, assessment-issuance, universal-resolver and assigned-evidence SQL functions are executable only by `service_role`.
- Append-only disclosure, tenant-event-reference and Tutor-provenance tables do not grant update/delete to `service_role`.
- Synthetic read-only preflight checks returned: no current disclosure (`decision: none`), no matching source event (`found: false`), and no educator assignment (`learner_not_assigned`).

### Data and activation boundaries

No tenant, role grant, learner relationship, purpose-specific learner reference, disclosure decision, domain pack, competency crosswalk, purpose-policy mapping, tenant projection or Tutor-provenance row was seeded. The staging source evidence table contains 18 pre-existing events; this deployment did not create, backfill, project, disclose, or modify those events. They remain unavailable for institutional delivery unless every separate provenance, consent, eligibility, tenant, pack and crosswalk gate is met.

The educator and learner disclosure interfaces in PRs #111 and #112 are not part of this backend deployment. No class roster, tenant administration, gradebook, batch review, or institutional export is available from this release.

### CI and production separation

The exact source heads for PR #109 (`fce9b2f1af2768dcb987e499edfb97a6b40b0cd8`) and PR #110 (`2776aa620afa1b4605471f0966a981060c852037`) had successful release-validation workflow runs #741 and #747 respectively. The hosted staging migrations and deployment were then independently read back from the staging project.

Production remains unchanged: it still has 15 applied migrations and the existing ten production Edge Functions; neither `learning-evidence-disclosure` nor `tenant-learning-evidence` is deployed there. The production R42 learner-record feature remains disabled.

**Current result:** the server-side staging preflight and assigned-read boundary are deployed and permission-checked. This is not production institutional multi-tenancy activation, not proof of an end-to-end educator UI, and not a learner-record collection or disclosure authorization.
