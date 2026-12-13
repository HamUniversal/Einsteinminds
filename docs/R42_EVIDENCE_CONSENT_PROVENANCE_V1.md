# R42 Evidence-to-Consent Provenance v1

**Status:** Applied to isolated Einsteinminds-R42-Staging on 13 December 2026 (migration `r42_evidence_consent_provenance_v1`); staging `learning-record` Edge Function v18 deployed; PR #106 remains open draft. No production deployment or activation is authorized.  
**Version:** 1.0.0  
**Date:** 13 December 2026  
**Builds on:** R42 assessment lifecycle, append-only consent ledger, and Universal Learning Kernel source contracts.

## 1. Purpose

Every evidence event must retain the exact consent decision that authorized the assessment which produced it. Joining a historical evidence row to the current assessment session is not sufficient because the session is mutable and a new assessment can replace the (user_id, thread_id) row.

This change stores an immutable consent_event_id on every learning_evidence_events row and enforces that the referenced consent event belongs to the same learner.

## 2. Database invariant

- public.learning_evidence_events.consent_event_id is required.
- The consent ledger has a unique (id, user_id) key.
- A composite foreign key maps (consent_event_id, user_id) to (learning_record_consent_events.id, user_id).
- The assessment completion RPC copies v_session.consent_event_id onto the event in the same transaction that completes the assessment.
- Idempotent retries compare the existing event's consent reference to the assessment session's exact reference.
- A learner cannot attach another learner's otherwise-valid consent event to their evidence.
- The existing consent ledger and evidence event privilege boundaries remain unchanged.

## 3. Staging migration and historical audit

The migration is recorded in the isolated project's Supabase migration history as version `20261213042441`, name `r42_evidence_consent_provenance_v1`. It adds the required event-level consent reference, the same-user composite foreign key and the consent-aware assessment completion RPC.

The legacy backfill used only the append-only consent ledger. It linked an event only when exactly one consent decision existed for the same learner before that event and that decision was a qualifying self-grant for the required purpose, consent policy, eligibility policy, valid notice hash and eligibility reference. It did not infer historical consent from the mutable assessment-session table.

The read-only pre-apply audit on 13 December 2026 found 18 evidence events for one learner across seven threads, one qualifying consent-ledger grant, and 10 current assessment sessions. All 18 events occurred after that grant; all 18 had exactly one prior qualifying decision; all 10 sessions referenced the same grant. There were zero ambiguous, missing, later, withdrawn, wrong-purpose, cross-user or otherwise non-qualifying decisions. The exact same checks were repeated after migration.

Post-migration verification confirmed:
- `learning_evidence_events.consent_event_id` is UUID and NOT NULL.
- The composite foreign key is `(consent_event_id, user_id) → learning_record_consent_events(id, user_id)`.
- All 18 event rows have a reference, all reference the one prior same-learner grant, with zero broken/cross-user links and zero consent-after-event cases.
- `complete_learning_assessment` now writes `v_session.consent_event_id` and checks it in idempotent completion; the unchanged function signature is still executable only by `service_role`.
- The Agent and Tutor preview Edge Functions retain their existing versions and JWT requirement; the updated SQL RPC preserves their current call contract.
- The `learning-record` Edge Function is deployed as version 18 with JWT verification enabled and includes `consent_event_id` in its event projection.

This is a verified staging migration, not approval for production collection. Do not copy it into production or enable the production R42 flag as part of this milestone.
## 4. Application boundary

The server-issued assessment session already captures the consent event ID. The event builder now carries it into the server-owned evidence object, and the atomic database completion RPC is the only path that appends the event. The learning-record export/projection selects the reference so an authorized learner can interpret the event's purpose provenance; staging version 18 is deployed with that projection. The incremental migration also redefines `public.complete_learning_assessment` with the same function signature, preserving compatibility with the currently deployed Agent Edge Function while changing the database write to persist the exact session consent ID and validate it during idempotent completion.

The change does not create a new client write path, route, institutional API, tenant assignment or guardian permission. It does not turn a model response into an independent achievement or credential.

## 5. Regression coverage

The PostgreSQL 17/local Supabase suite checks:

1. A simulated legacy evidence table is backfilled only from its unique qualifying prior same-learner grant; a later withdrawal does not rewrite the original reference.
2. Ambiguous or non-qualifying histories fail closed. Evidence rows require a consent reference.
3. A composite foreign key rejects a consent event belonging to another user.
4. The atomic supported and independent assessment paths preserve the exact consent_event_id from the assessment session.
5. Existing idempotency rules reject an attempt replay whose consent provenance differs.
6. Local Agent integration reads back the stored event and compares the reference to the assessment session.
7. Unit-level evidence construction retains the same server-issued ID.

## 6. Universal contract limitation

This fixes the historical link in R42 staging, but does not complete the canonical evidence adapter. The Universal Learning Evidence envelope still needs a reviewed versioned mapping from R42 consent_event_id to canonical purposeScope.decisionRef, as well as the remaining tenant, learner pseudonym, competency/domain-pack, assessment semantics and policy-version mappings. No canonical adapter or interoperability conformance is claimed.

## 7. Release boundary

The migration and event-field change are staging-only. Production EM_R42_LEARNING_RECORDS_ENABLED remains false. Do not apply this change to production, seed learner evidence, or enable a real data flow without separate privacy, retention, security and release approval.
