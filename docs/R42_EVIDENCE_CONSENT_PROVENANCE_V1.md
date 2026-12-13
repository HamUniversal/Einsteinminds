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

supabase/r42/learning_evidence_consent_provenance.sql is an incremental migration for the isolated R42 staging project. If the column is absent, it adds the column without fabricating historical values. If any pre-existing evidence row lacks a consent link, the migration raises an exception and rolls back. There is no automatic join to the mutable assessment-session table.

The connected Einsteinminds-R42-Staging project was verified to have zero public.learning_evidence_events rows before this migration. Apply only after the exact branch CI is green, recheck that the table is still empty, then verify the column is non-null and the composite foreign key exists.

## 4. Application boundary

The server-issued assessment session already captures the consent event ID. The event builder now carries it into the server-owned evidence object, and the atomic database completion RPC is the only path that appends the event. The learning-record export/projection selects the reference so an authorized learner can interpret the event's purpose provenance.

The change does not create a new client write path, route, institutional API, tenant assignment or guardian permission. It does not turn a model response into an independent achievement or credential.

## 5. Regression coverage

The PostgreSQL 17/local Supabase suite checks:

1. Evidence rows require a consent reference.
2. A composite foreign key rejects a consent event belonging to another user.
3. The atomic supported and independent assessment paths preserve the exact consent_event_id from the assessment session.
4. Existing idempotency rules reject an attempt replay whose consent provenance differs.
5. Local Agent integration reads back the stored event and compares the reference to the assessment session.
6. Unit-level evidence construction retains the same server-issued ID.

## 6. Universal contract limitation

This fixes the historical link in R42 staging, but does not complete the canonical evidence adapter. The Universal Learning Evidence envelope still needs a reviewed versioned mapping from R42 consent_event_id to canonical purposeScope.decisionRef, as well as the remaining tenant, learner pseudonym, competency/domain-pack, assessment semantics and policy-version mappings. No canonical adapter or interoperability conformance is claimed.

## 7. Release boundary

The migration and event-field change are staging-only. Production EM_R42_LEARNING_RECORDS_ENABLED remains false. Do not apply this change to production, seed learner evidence, or enable a real data flow without separate privacy, retention, security and release approval.
