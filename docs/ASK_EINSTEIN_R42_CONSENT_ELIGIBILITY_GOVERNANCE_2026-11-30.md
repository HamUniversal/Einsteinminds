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

The R42.1 branch currently contains source for:

- A fail-closed server-side eligibility check using trusted `app_metadata`; user-editable metadata cannot grant eligibility.
- A consent-event ledger proposal and a dedicated `learning-record-consent` Edge Function with authenticated `status`, `grant`, and `withdraw` actions.
- Tutor evidence-write and learner-record read gates that consult the newest server-stored consent event; a withdrawal deny marker in trusted `app_metadata` is an additional fail-safe.
- A proposed append-only evidence schema and authenticated summary, review-queue, and export reader.
- Idempotency keys, policy-version and server-configured notice-hash checks, plus tests for withdrawal, account isolation, provenance and insert-only permissions.
- CI type checks for both new Edge Functions and source-level regression checks.

The following are **not implemented or validated**:

- The trusted eligibility/age-verification process that provisions the required eligibility marker and reference.
- An approved final consent notice and its production SHA-256 environment value.
- Production authorization to enable enrollment; the production workflow switch must remain unset/false.
- A verifiable guardian-authorization process for a child.
- A hosted Supabase preview project and hosted project-specific Auth/RLS/service-role acceptance.
- Reviewed retention/deletion behavior and manual desktop/mobile/accessibility acceptance.

The branch now contains a **server-gated Settings/Ask integration scaffold**. The Settings grant control is rendered only when the server confirms trusted eligibility and returns the exact notice text with a matching configured SHA-256 hash while the enrollment flag is enabled. The checkbox starts unchecked. The Ask cross-session mastery and review display is loaded only when the server confirms active consent. Parent-managed/supervised sessions are excluded on the client and remain vetoed server-side. If the endpoint, schema, notice or eligibility is unavailable, the panel stays hidden and ordinary tutoring continues.

The local Supabase integration harness uses a clearly marked CI-only notice fixture to exercise this workflow. That fixture is not the product's approved consent notice and is never deployed to the hosted Einstein Minds project.

The Supabase organization is on the Free plan and the project has no isolated development branch; only its existing `main` branch is listed. The SQL remains a preview-only proposal and neither new Edge Function is deployed.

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
- That the independence/support classification is produced by Einstein's tutor model from lesson context; it is not separately verified by a human or an independent server-side assessment and may be imperfect.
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

## 6. Trusted server-side eligibility and consent state

The non-child eligibility check requires these server-controlled Supabase `app_metadata` values:

- `account_type`: `learner_minimum_age` or `adult_role_minimum_age`.
- `learning_record_eligibility_verified === true`.
- `learning_record_eligibility_policy_version === "r42-eligibility-v1"`.
- Canonical ISO `learning_record_eligibility_verified_at`.
- UUID `learning_record_eligibility_reference` identifying the separately verified eligibility decision.

The eligibility-verification workflow that creates those values is not implemented. Until it is independently reviewed and available, every account fails eligibility and remains disabled. A parent-managed-child signal in trusted account metadata or user-editable metadata/age-band vetoes eligibility. User-editable metadata can never grant permission.

Consent itself is **not** represented by grant booleans in Auth metadata. The append-only `public.learning_record_consent_events` ledger is the source of truth. A grant is valid only when the newest event is a `granted` event for the authenticated user, actor type `self`, purpose `longitudinal_learning_evidence`, the supported consent policy version, a valid server-side notice hash, and the exact eligibility reference currently held in trusted metadata. A later `withdrawn` event disables the feature.

The `learning-record-consent` Edge Function:
- Validates the bearer token with Supabase Auth and obtains fresh account metadata by user ID.
- Derives the actor and owner from that authenticated identity; it accepts no client-supplied user or guardian ID.
- Requires a UUID `Idempotency-Key` for mutations.
- Requires verified eligibility, explicit `confirmed: true`, the current policy version, a matching server-configured notice hash, and `LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED=true` before a grant can be appended.
- Allows the authenticated owner to withdraw. It sets the trusted `learning_record_consent_blocked` deny marker before appending a withdrawal event. The deny marker only blocks access; it never grants consent.
- Does not use an Auth metadata consent flag to grant access. The durable ledger event remains authoritative.

The production consent enrollment switch must remain unset/false and the approved notice text/hash must remain unconfigured until the actual notice, eligibility process, hosted preview migration, security tests, and user-facing experience have been reviewed. The Settings endpoint now exposes notice text only when `LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED=true`, `LEARNING_RECORD_CONSENT_NOTICE_TEXT` is present, and its SHA-256 equals `LEARNING_RECORD_CONSENT_NOTICE_SHA256`. The grant endpoint independently recomputes and verifies that same text/hash pair. This is a technical gate, not proof that a legal notice has been approved. The CI-only fixture must not be copied to production.

Only a reviewed server-side eligibility process may set eligibility metadata. Only the authenticated consent function may set the withdrawal deny marker. Never manually enable production eligibility or consent metadata to unblock tests.

## 7. Consent ledger and database access proposal

The branch now contains a preview-only SQL proposal for `public.learning_record_consent_events`. Its fields include:

- Server-generated event UUID and timestamp.
- Owner and actor IDs (constrained to the same authenticated person for the current self-consent-only path).
- Actor type, decision (`granted` or `withdrawn`), and fixed purpose.
- Consent policy version and SHA-256 hash of the exact consent notice.
- Eligibility policy version and the UUID reference to the verified eligibility decision.
- A per-user UUID idempotency key and schema version.

The table has RLS enabled. `anon` and `authenticated` receive no access. The server role receives only SELECT and INSERT; UPDATE, DELETE, TRUNCATE and other mutation privileges are revoked. Both the grant and withdrawal endpoints append a new row rather than modifying history. The current child/guardian path is intentionally excluded.

The existing `learning_evidence_events` table is also proposed as append-only: authenticated users can read only their own events through RLS; the server role can SELECT and INSERT but not update or delete. The tutor now uses insert-only writes and treats a duplicate-key conflict as an idempotent retry.

This is still a migration proposal. Do not apply it to production. Isolated Supabase migration, Data API exposure, RLS, grants, and advisor checks remain to be completed and verified.

## 8. Withdrawal, deletion, and account lifecycle

Withdrawal and deletion are different operations:

- **Withdrawal** stops future evidence collection and denies new reads through the feature gate. The UI must acknowledge the change only after the server confirms it.
- **Deletion request** begins a clearly scoped, authenticated process for existing evidence and derived data. It must explain any legally required retention exceptions before final confirmation.
- **Account closure** must be reconciled with the existing Auth user deletion and workspace retention behavior.
- **Eligibility expiry or unresolved conflict** suspends new processing until reviewed.

The withdrawal path first sets a trusted deny marker in Auth metadata, then appends the immutable withdrawal event. If the deny-marker update fails, the endpoint does not claim success. If the event append fails after the marker is set, record reads and tutor writes still remain blocked; the endpoint reports that access is disabled but the audit event needs retry/support attention. A new grant can clear the deny marker only after its new grant event has been successfully appended.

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
| Withdrawal event insert fails after deny marker succeeds | Access remains blocked; do not report audit completion |
| A stale retry of an old withdrawal arrives after a newer grant | Do not override the newer grant decision |

Tests must use separate test users and an isolated Supabase preview database. Mock-only tests are useful but do not replace real JWT/RLS/service-role integration tests.

## 10. Implementation sequence and stop conditions

1. **Policy and data map:** identify applicable markets, account types, data purposes, notices, retention and guardian requirements with qualified privacy/legal review.
2. **Threat model:** map account lifecycle, parent/child relationships, JWT freshness, support/admin access, exports, withdrawal and deletion.
3. **Consent UX:** implement separate opt-in, policy version display, decline path, withdrawal and account-specific status; keep existing tutoring unchanged.
4. **Trusted workflow:** complete the reviewed server-side eligibility process, approve the notice and hash, then configure the consent switch and test the append-only grant/withdraw workflow. The consent endpoint source exists, but it is not deployed or enabled.
5. **Preview database:** obtain an isolated Supabase development environment, generate a CLI migration, apply only to preview, inspect RLS and Supabase advisors.
6. **Authenticated tests:** exercise separate adult/learner and guardian/child identities, cross-account denial, retries, withdrawal, export and deletion.
7. **UI integration:** connect the R42 summary/review panels only after the service and consent gates pass.
8. **Manual acceptance:** desktop, mobile, keyboard, screen reader, localization, empty/error/offline states, and existing Ask Einstein regressions.
9. **Release review:** inspect the complete diff, privacy notice, migration, function source hash, rollback and data handling. Obtain separate explicit production approval.

Stop the release if any eligibility state is ambiguous, if a child account can be enabled through the adult path, if consent provenance cannot be demonstrated, if an isolated database is unavailable, or if cross-account tests fail.

## 11. Current disposition

- Evidence feature: **OFF for all accounts**.
- Adult/learner consent UX: **not implemented**.
- Trusted eligibility verification: **not implemented; no account currently satisfies the required eligibility reference**.
- Guardian/child pathway: **not approved and not implemented**.
- Consent ledger and grant/withdraw endpoint: **branch source and SQL proposal exist; not deployed or enabled**.
- Consent enrollment feature switch and approved notice hash: **not configured**.
- Supabase preview environment: **blocked by current Free plan**.
- SQL migration: **proposal only; not applied**.
- New Edge Functions: **branch source only; not deployed**.
- Production changes: **none authorized or made**.

**Release rule:** R42 learner records remain disabled until the full consent/eligibility process, isolated database validation, authenticated security tests, UI acceptance, and separate production release approval are complete.
