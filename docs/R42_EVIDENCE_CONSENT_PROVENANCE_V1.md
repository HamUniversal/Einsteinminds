# R42 Evidence-to-Consent Provenance v1

**Status:** Isolated-staging/source proposal in draft PR #106; no production deployment or activation is authorized.  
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

## 3. Fail-closed staging migration

supabase/r42/learning_evidence_consent_provenance.sql is an incremental migration for the isolated R42 staging project. For a legacy event, it uses only the append-only consent ledger and allows a backfill only when exactly one consent decision existed for the same learner before the event timestamp, and that sole decision is a qualifying self-grant for the required purpose, consent policy, eligibility policy, valid notice hash and eligibility reference. It never joins to the mutable assessment-session table.

Any missing, multiple, cross-user, later-than-event, withdrawn, wrong-purpose, wrong-policy or otherwise invalid historical decision stops the migration and rolls the transaction back. The unique-prior-decision rule is intentionally strict: even a second unrelated consent decision before an event makes its historical authorization ambiguous and requires manual review. Pre-populated event references are also checked for same-learner ownership, a prior timestamp and the qualifying self-grant properties.

A read-only audit of Einsteinminds-R42-Staging on 13 December 2026 found 18 legacy evidence events for one learner across seven threads, one consent-ledger event, and 10 assessment sessions. All 18 evidence events occurred after the single valid self-consent grant for the required purpose and policies; there were zero events without a prior grant and zero ambiguous prior decisions. All 10 current assessment sessions referenced that same grant. No withdrawal or competing consent decision existed at the time of audit. This supports a deterministic ledger-only backfill for the audited snapshot; it does not authorize guessing on any other dataset.

After the exact PR #106 CI passes, re-run the read-only audit immediately before applying the migration to ensure the event history has not changed. Apply only to the isolated staging project. Then verify all evidence rows have the expected same-learner prior consent ID, the column is NOT NULL, the composite foreign key exists, and the RLS/client-write restrictions are unchanged.

## 4. Application boundary

The server-issued assessment session already captures the consent event ID. The event builder now carries it into the server-owned evidence object, and the atomic database completion RPC is the only path that appends the event. The learning-record export/projection selects the reference so an authorized learner can interpret the event's purpose provenance. The incremental migration also redefines `public.complete_learning_assessment` with the same function signature, preserving compatibility with the currently deployed Agent Edge Function while changing the database write to persist the exact session consent ID and validate it during idempotent completion.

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
