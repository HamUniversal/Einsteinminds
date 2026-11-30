# Ask Einstein R42 — Consent, Eligibility & Learner-Record Governance

**Status:** Design proposal only; not a legal opinion, executable workflow, or authorization to enable learner records  
**Date:** 2026-11-30  
**Repository:** `HamUniversal/Einsteinminds`  
**Branch:** `feature/ask-einstein-r42-learning-intelligence`  
**Scope:** Future consent and eligibility controls for optional longitudinal learning-evidence storage

> **Current operating rule: OFF for every account.** R42 evidence writes and reads must remain disabled until a reviewed server-side consent and eligibility workflow exists and has passed isolated database and authenticated end-to-end tests. This document does not authorize collecting new records, changing production Auth metadata, deploying functions, or changing the production database.

---

## 1. Decision

The evidence feature is a separate, optional data-processing purpose. It must not be silently bundled into ordinary Ask Einstein use, acceptance of general Terms, marketing consent, or an AI-provider setting.

A learner must be able to use the existing tutor without enabling the proposed longitudinal record. Disabling the record must not disable ordinary tutor replies, existing lesson behavior, current account entitlements, or unrelated product functions.

No account is enabled by default. No child or parent-managed child account is enabled by this proposal.

## 2. Current verified implementation boundary

The R42.1 branch currently contains:

- A fail-closed helper that requires server-controlled Supabase `app_metadata` claims.
- A tutor-side optional evidence-write gate and a learner-record read gate.
- A proposed append-only evidence schema and authenticated summary, review-queue, and export reader.
- Automated tests proving that user-editable metadata cannot grant consent and that a supervised-child signal vetoes access.

The following are **not implemented or validated**:

- A user-facing consent and withdrawal journey.
- A trusted eligibility/age-verification process.
- A verifiable guardian-authorization process for a child.
- A durable consent and eligibility audit record.
- A server-side workflow that alone may grant or revoke the trusted claims.
- Authenticated database, RLS, service-role, or end-to-end acceptance tests.

The current Supabase organization is on the Free plan. Its project has no isolated development branch; only the existing `main` branch is listed. The proposed SQL has not been applied and the new Edge Function has not been deployed. These facts are release blockers, not reasons to test against production.

## 3. Permission model

Treat these as independent decisions:

1. **Account eligibility:** Is this account allowed to enable this feature under the product's reviewed eligibility policy?
2. **Authority:** Is the person making the decision the learner, or a guardian whose authority for the specific child has been established through an approved process?
3. **Purpose consent:** Has the appropriate person explicitly opted in to this clearly described longitudinal learning-record purpose?
4. **Current status:** Is that consent still active, within scope, and not withdrawn, expired, or suspended?
5. **Technical authorization:** Does the server currently recognize the required trusted claims and enforce the same decision for both writes and reads?

All five checks must pass. A frontend checkbox or a client-supplied flag is never sufficient.

### 3.1 Eligibility decision matrix

| Account situation | Default | Permitted future path |
|---|---|---|
| Unknown age or unverified eligibility | OFF | Remain off until an approved eligibility path is completed |
| Adult account | OFF | Explicit self-consent after reviewed eligibility checks |
| Learner account meeting the product's verified minimum-age rule | OFF | Explicit learner consent through an age-appropriate flow, where permitted by the approved policy |
| Parent-managed child account | OFF | No enablement until a separate guardian-consent, child-privacy, retention, and account-linkage design is approved and validated |
| Conflicting or missing account/guardian signals | OFF | Resolve through the approved support/verification process; never infer permission |
| Consent withdrawn, expired, or suspended | OFF | Stop new writes immediately; any reactivation requires a new valid consent decision |

This matrix is a product safety baseline, not a determination of which laws apply in every country or state. The applicable age thresholds, verification requirements, notices, and guardian rules must be reviewed for the actual markets and user populations before implementation.

### 3.2 No age inference

Do not infer age, grade, guardian status, or authority from chat content, writing style, voice, profile photographs, curriculum questions, payment status, email ownership, or model output.

Do not collect a full date of birth, identity document, or biometric data merely because it is convenient. The eligibility design must use the least intrusive approved method and retain only the minimum result needed to support the decision. Any third-party verification provider requires a separate security, privacy, and vendor review.

## 4. Consent requirements

The consent screen must explain in plain, age-appropriate language:

- That this is optional and ordinary tutoring still works when it is off.
- What structured evidence is recorded (for example, subject/concept, assessment outcome, support/independence classification, and timestamps).
- What is not recorded by default (full chat transcripts, raw answer text, uploaded document contents, secrets, and provider credentials).
- Why the record is used (continuity, explainable progress summaries, and relevant review suggestions).
- Which services process or store the record and which account can access it.
- How to view, export, withdraw consent, and request deletion.
- Any applicable retention period and the consequences of withdrawal.
- The policy version being accepted.

Consent must be a separate, affirmative action. No preselected control, implied consent, inactivity, continued use, or bundled Terms acceptance may enable the feature.

The learner must be able to decline without losing access to ordinary tutoring. Do not use manipulative wording, repeated prompts, countdowns, or a degraded tutor experience to pressure consent.

## 5. Guardian pathway — separate release gate

Parent-managed children currently have a deliberately limited cloud-sync boundary. Preserve it.

Before considering any child learning-record storage, a separate design must establish and test:

1. The guardian's authenticated identity and authority for the specific child account.
2. A verified server-side guardian-to-child relationship that cannot be created by editing user metadata.
3. A clear notice describing the precise child data and purpose.
4. A separate affirmative guardian decision for that child and purpose.
5. An age-appropriate explanation to the child and an appropriate way to respect the child's objection or withdrawal, as required by the reviewed policy.
6. Guardian withdrawal, relationship removal, account closure, and child transition-to-eligible-account handling.
7. Access separation so one guardian or child cannot read another family's records.
8. Data export, deletion, retention, incident response, and support procedures.

An email address, shared device, payment relationship, user-editable `account_type`, or parent-selected frontend flag does not prove guardian authority.

**Until this separate gate is complete, parent-managed child records remain disabled.** Do not solve a UI problem by copying child claims into trusted metadata manually.

## 6. Trusted server-side state

The R42 helper requires the following server-controlled `app_metadata` for the non-child path:

- `account_type`: `learner_minimum_age` or `adult_role_minimum_age`.
- `learning_record_enabled === true` and `learning_record_consent === true`.
- `learning_record_consent_state === "active"`.
- A UUID `learning_record_consent_record_id` referencing the durable consent audit event.
- `learning_record_consent_policy_version === "r42-learning-record-v1"`.
- Canonical ISO `learning_record_consent_at`.
- `learning_record_consent_actor === "self"` and `learning_record_consent_actor_user_id` matching the authenticated user ID.
- `learning_record_eligibility_verified === true`.
- `learning_record_eligibility_policy_version === "r42-eligibility-v1"` and canonical ISO `learning_record_eligibility_verified_at`.

These claims are a minimum runtime gate, not a complete consent system and not proof by themselves that the referenced audit event exists. The future server workflow must verify and write the durable consent/eligibility record before setting the claims. Missing, malformed, mismatched, revoked, or unrecognized provenance fails closed. The exact policy versions are implementation identifiers that must be updated through reviewed versioned notices and eligibility rules—not changed ad hoc.

Future provisioning must be performed only by a dedicated server-side workflow after the required checks. The client must never call an admin Auth API, write `app_metadata`, or submit arbitrary eligibility/guardian claims.

Authorization must use fresh server-validated user state, not trust claims copied from a browser request or stale client-side profile. The existing rule that user-editable `user_metadata` can never grant consent must remain. A child/supervised signal must continue to veto enablement.

Only the server-side consent workflow may enable or disable the trusted claims. Do not manually set production claims to unblock tests.

## 7. Minimal auditable consent record — design proposal

Before any enablement, the system needs a durable record of the decision. A future consent ledger should capture only the fields justified by the approved purpose, such as:

- Opaque consent-record ID.
- Learner/account ID.
- Decision: granted, withdrawn, expired, or administratively suspended.
- Purpose identifier, such as `longitudinal_learning_evidence`.
- Consent notice/policy version and immutable content hash.
- Actor account ID and actor role (learner, adult account holder, or verified guardian).
- Eligibility decision code and verification method/reference, without storing raw identity documents or unnecessary DOB.
- Guardian-to-child relationship reference where the separate child pathway is approved.
- Server-generated decision timestamp, request/correlation ID, and application version.
- Scope and effective timestamp for withdrawal or suspension.

The ledger should be append-only for ordinary clients. A correction or new decision should create a new event; it must not silently rewrite the original decision. Access to this ledger must be restricted to the small set of server-side workflows and authorized administrative processes. Do not expose it as a public profile or general dashboard.

This is a logical design, not a finalized SQL schema. Exact columns, RLS, privileges, retention, and deletion interactions must be reviewed against the actual Supabase schema before migration.

## 8. Withdrawal, deletion, and account lifecycle

Withdrawal and deletion are different operations:

- **Withdrawal** stops future evidence collection and denies new reads through the feature gate. The UI must acknowledge the change only after the server confirms it.
- **Deletion request** begins a clearly scoped, authenticated process for existing evidence and derived data. It must explain any legally required retention exceptions before final confirmation.
- **Account closure** must be reconciled with the existing Auth user deletion and workspace retention behavior.
- **Eligibility expiry or unresolved conflict** suspends new processing until reviewed.

The withdrawal path must fail closed if the audit write or trusted-claim update cannot be completed consistently. It must not show a false success message. New events must not be accepted while the account is in a pending or ambiguous state.

The deletion design must cover source events, derived projections, review state, cached copies, exports held by the service, backups and applicable retention constraints. Do not promise immediate physical removal from every backup unless the actual storage and backup lifecycle can guarantee it.

## 9. Required authorization and abuse tests

The preview acceptance suite must prove at least the following:

| Scenario | Expected result |
|---|---|
| No consent record or no trusted consent claims | Deny read and write |
| User edits `user_metadata` to set consent flags | Deny |
| Client supplies another `user_id`, role, or guardian ID | Ignore or reject; server derives identity |
| Eligible account has not taken the separate affirmative action | Deny |
| Consent is withdrawn or suspended | Deny new reads/writes according to the reviewed withdrawal policy |
| Consent policy version is obsolete or invalid | Deny until a valid renewed decision exists |
| Parent-managed child signal exists in either trusted or user metadata | Deny under the current adult/learner path |
| Guardian relationship is missing, revoked, or mismatched | Deny child-record access |
| Guardian attempts to access a different child | Deny |
| Two users attempt cross-account reads or writes | Deny through JWT identity and RLS |
| A consent or database operation fails midway | Fail closed; no partial enablement |
| A duplicate request is retried | Idempotent decision handling; no duplicate grant |
| Tutor evidence write fails | Tutor reply still works; no false record-sync success |
| Browser attempts direct insert/update/delete on evidence or consent ledger | Deny |

Tests must use separate test users and an isolated Supabase preview database. Mock-only tests are useful but do not replace real JWT/RLS/service-role integration tests.

## 10. Implementation sequence and stop conditions

1. **Policy and data map:** identify applicable markets, account types, data purposes, notices, retention and guardian requirements with qualified privacy/legal review.
2. **Threat model:** map account lifecycle, parent/child relationships, JWT freshness, support/admin access, exports, withdrawal and deletion.
3. **Consent UX:** implement separate opt-in, policy version display, decline path, withdrawal and account-specific status; keep existing tutoring unchanged.
4. **Trusted workflow:** implement server-only eligibility decisions, append-only audit events, and controlled `app_metadata` provisioning/revocation.
5. **Preview database:** obtain an isolated Supabase development environment, generate a CLI migration, apply only to preview, inspect RLS and Supabase advisors.
6. **Authenticated tests:** exercise separate adult/learner and guardian/child identities, cross-account denial, retries, withdrawal, export and deletion.
7. **UI integration:** connect the R42 summary/review panels only after the service and consent gates pass.
8. **Manual acceptance:** desktop, mobile, keyboard, screen reader, localization, empty/error/offline states, and existing Ask Einstein regressions.
9. **Release review:** inspect the complete diff, privacy notice, migration, function source hash, rollback and data handling. Obtain separate explicit production approval.

Stop the release if any eligibility state is ambiguous, if a child account can be enabled through the adult path, if consent provenance cannot be demonstrated, if an isolated database is unavailable, or if cross-account tests fail.

## 11. Current disposition

- Evidence feature: **OFF for all accounts**.
- Adult/learner consent UX: **not implemented**.
- Trusted eligibility verification: **not implemented**.
- Guardian/child pathway: **not approved and not implemented**.
- Consent audit ledger: **design only**.
- Supabase preview environment: **blocked by current Free plan**.
- SQL migration: **proposal only; not applied**.
- New Edge Function: **branch source only; not deployed**.
- Production changes: **none authorized or made**.

**Release rule:** R42 learner records remain disabled until the full consent/eligibility process, isolated database validation, authenticated security tests, UI acceptance, and separate production release approval are complete.
