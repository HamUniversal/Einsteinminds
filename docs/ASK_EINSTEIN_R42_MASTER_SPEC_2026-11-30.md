# Ask Einstein R42 — Master Product & Acceptance Specification

**Document status:** Draft specification on an isolated development branch  
**Date:** 2026-11-30  
**Repository baseline:** `HamUniversal/Einsteinminds`  
**Baseline commit:** `332b42cebb46c7d1849173a723c839ac039856e6`  
**Branch:** `feature/ask-einstein-r42-learning-intelligence`  
**Release target:** Not scheduled; production deployment is not authorized by this document.

> This branch contains isolated R42 implementation source, SQL migration proposals, tests, and technical documents. It does not change the production database, deployed Edge Functions, production authentication, billing, provider settings, Hostinger production configuration, or production deployment. All R42 learner-record access remains disabled; no migration or function has been deployed.

---

## 1. Executive decision

R42 should evolve Ask Einstein from a capable adaptive tutor into an **evidence-backed learning system**.

The current tutor already has a broad instructional foundation: IPO learning, adaptive explanations, diagnostics, pathways, misconception repair, evidence-aware assessment, curriculum design, role-play, simulation, systems thinking, and study-strategy coaching. Its next major limitation is not a lack of additional prompt instructions. It is the lack of a single, durable and inspectable learner evidence model that consistently connects what the learner does in a lesson to what Einstein recommends next.

R42 will connect four layers:

1. **Teach:** the existing R37–R41 adaptive tutor continues to serve the learner's immediate request.
2. **Record:** meaningful learning evidence is captured in a structured, privacy-conscious record.
3. **Interpret:** deterministic, testable rules summarize progress and identify the next useful learning action.
4. **Present:** a compact learner workspace makes progress, pathways and review useful without obstructing the conversation.

The desired result is continuity across supported sessions and devices, defensible progress indicators, more useful review, and a cleaner experience—without replacing the existing tutor or weakening its contracts.

### Product principle

**Measure demonstrated learning, not chatbot activity.**

Messages sent, time spent, streaks, clicks, confidence statements and AI-generated explanations are not proof of learning. R42 must prioritize independent performance and meaningful evidence.

---

## 2. Verified source baseline and release caveats

The design is based on the current GitHub `main` snapshot at commit `332b42cebb46c7d1849173a723c839ac039856e6` (merged November 29, 2026), including:

- `supabase/functions/agent/index.ts`
- `scripts/validate-tutor.mjs`
- `scripts/validate-release.mjs`
- `docs/ASK_EINSTEIN_TUTOR_R36_2026-11-29.md` through `R41`
- `README.md`, `README-HOSTINGER.md`, and `docs/PRODUCTION_RELEASE_R3_4_TUTOR_V46_2026-11-28.md`

### 2.1 Capabilities already represented in current source

- Supported modes: `general`, `research`, `explain`, `create`, `analyze`, `code`, `translate`, `math`, `write`, `teach`, `debate`, `summarize`.
- Teaching intents: `hint`, `alternate`, `example`, `check`, `breakdown`, `full`.
- Explicit teach-mode request flags: `path_request`, `diagnostic_request`, `repair_request`.
- IPO-adaptive teaching and subject-specific reasoning.
- Learning-path, diagnostic and misconception normalization.
- A structured 14-field `EM_STATE` contract: `subjectArea`, `learnerLevel`, `lessonGoal`, `currentConcept`, `assessedConcept`, `independentCheck`, `learningPath`, `diagnostic`, `misconceptions`, `understanding`, `lastCheck`, `misconception`, `nextStep`, and `evidence`.
- Bounded supplied conversation history and mastery context.
- Resource-directory lookup and optional provider metadata enrichment.
- Document text context with bounded extraction supplied by the frontend.
- Authenticated user validation, entitlement checks, daily free-usage enforcement, provider routing and bounded model output.
- R37 adaptive cognition; R38 curriculum and assessment; R39 scenario and role-play; R40 systems thinking; R40.1 quality corrections; R41 universal learning design and self-regulation.

### 2.2 Current-source versus production status

The latest GitHub source contains the R41 runtime. The source records available in the repository are not fully consistent about the currently deployed Edge Function version: the November 28 production release record identifies `agent` v46, while the R40.1.2 acceptance notes reference a later production agent version. That discrepancy must be reconciled against live Supabase function metadata and an exact source fingerprint before any deployment decision.

The repository's root homepage is large and the GitHub file-content interface did not return its complete body during this planning exercise. Therefore this specification does not claim that every R41 source change or every proposed R42 interface element is already live.

**R42 release gate:** establish exact production frontend and Edge Function parity before implementation or deployment. Do not infer a live version from a filename, release note or GitHub branch alone.

### 2.3 Existing functionality that must remain intact

- All existing modes, intents, request flags and response contracts.
- The exact existing 14-field `EM_STATE` shape and nested `learningPath`, `diagnostic` and `misconceptions` shapes.
- Current lesson continuity and response-marker cleaning.
- Supabase JWT validation, user ownership, entitlement checks and quota enforcement.
- Existing provider selection, fallback and bounded context/output behavior.
- Resource-directory behavior and provenance/status handling.
- Existing document-context limits and untrusted-document instructions.
- Existing application navigation, authentication, subscriptions, PayPal, backup/import/export and other unrelated product capabilities.
- The classic workspace and its required support files while that workspace remains supported.
- Existing rollback function and production secrets.

No existing behavior may be removed merely to make the R42 implementation simpler.

---

## 3. Product vision, objectives and non-goals

### 3.1 Objectives

R42 must:

1. Create a durable, user-owned learning record from meaningful evidence.
2. Link learning goals, concepts, lessons, attempts and review items.
3. Distinguish independent performance from supported performance.
4. Apply the existing mastery standard consistently: at least two distinct independent correct checks for the exact concept before status can be `secure`; delayed retention requires actual delayed evidence.
5. Preserve continuity across supported sessions and devices without relying on raw chat history as the sole record.
6. Provide a transparent, explainable review queue.
7. Show progress in a compact, accessible workspace.
8. Let learners inspect, correct, export and request deletion of their learning data through authorized application flows.
9. Keep the tutor's teaching response fast and avoid extra AI calls for routine recordkeeping.
10. Add automated tests for evidence integrity, access isolation, compatibility and regressions.

### 3.2 Non-goals for R42

Do not include these in the first R42 release:

- Replacing the current tutor prompt with another monolithic prompt.
- Rebuilding the entire Einstein Minds application or redesigning unrelated routes.
- Removing or replacing existing modes, controls, lesson functions or the classic workspace.
- Adding a new AI provider or changing the current provider solely for this release.
- Claiming real IQ/EQ, a world ranking, guaranteed educational outcomes or certified mastery.
- Unrestricted web browsing, autonomous web agents, code execution, voice conversations, pronunciation scoring, image understanding, OCR, or physical/VR simulation.
- School-wide teacher/administrator dashboards, social feeds, public learner profiles, leaderboards, streak pressure or behavioral surveillance.
- Collecting disability diagnoses, sensitive family information or unnecessary personal data.
- Automatically enrolling minors or expanding child data processing without the appropriate guardian/consent and legal review.
- Making unreviewed changes to billing, PayPal, Supabase Auth, DNS, SSL, CDN, hosting runtime or production deployment.

These may be future product proposals, but they are not implied by R42.

---

## 4. Core learner experience

### 4.1 Start or continue learning

A learner can continue a prior goal or create a new goal. Einstein uses only learner-supplied or application-verified context, such as:

- Subject and concept.
- Learner's stated course, curriculum or level.
- Personal learning objective.
- Language and explicitly requested accessibility preferences.
- Prior evidence already recorded for that learner.

Einstein must not infer a learner's age, grade, diagnosis, ability, identity or curriculum from weak signals.

The learner can still ask an ordinary question without creating a goal, diagnostic or study plan.

### 4.2 Teach normally

The existing Ask conversation remains the primary learning surface. The R37–R41 teaching behavior continues to honor the immediate request. A direct answer remains valid; interactive teaching continues to use one coherent idea and one purposeful check question when appropriate.

### 4.3 Capture evidence selectively

The application captures a structured evidence event only when a meaningful learning event occurs. Examples:

- A learner submits an answer to a check.
- A diagnostic item is completed.
- A hint or worked example was used before a response.
- A misconception repair is attempted.
- An independent check is passed.
- A pathway module is completed with evidence.
- A scheduled review is attempted.

Do not write a database event for every keystroke, token, assistant sentence or UI click.

### 4.4 Show an understandable progress summary

The learner can see:

- Current goal and subject.
- Concepts introduced, developing and secure.
- Evidence behind a status.
- Recent independent checks.
- Misconceptions being worked on.
- The next recommended action.
- Review items due or upcoming.

Every meaningful status should be inspectable. A learner must be able to understand why a concept is labelled developing or secure.

### 4.5 Review and transfer

Einstein offers short, relevant retrieval checks based on prior evidence. It may vary the context or representation, but must preserve the exact concept being assessed.

A review attempt is new evidence; it must not be counted twice. A supported answer after a hint is recorded as supported, not independent.

### 4.6 Learner control

The learner may:

- View their record.
- Correct a factual goal or context field.
- Dismiss or postpone a suggested review.
- Export their data.
- Request deletion using an authenticated, auditable flow.
- Continue with a new topic without being forced to complete a prior pathway.

---

## 5. R42 functional requirements

### R42-F01 — Learner-owned goals

Support user-owned goals with title, subject, intended outcome, optional curriculum reference, optional stated level, status and timestamps. Multiple active goals are permitted, but the interface should keep the active selection clear.

### R42-F02 — Concept identity

Represent a concept by a stable canonical key and subject domain. Support synonyms and curriculum-specific labels without treating synonymous labels as different concepts. Do not assert that an unofficial concept map is an official curriculum.

### R42-F03 — Evidence event capture

Use append-only evidence events for assessed learning activity. Each event must include a stable event ID, user ownership, event type, concept/goal association where known, outcome, independence/support status, assessment time, source and algorithm/schema version.

### R42-F04 — Evidence quality

Distinguish at least:

- `independent_correct`
- `independent_partial`
- `independent_incorrect`
- `supported_correct`
- `supported_partial`
- `supported_incorrect`
- `not_assessed`

The event must also preserve the support used (none, cue, hint, scaffold, worked example, full solution) when known and an `independence_basis` field identifying the classification source. The current `tutor_model_assessment` basis is an AI tutor assessment from lesson context; it is not human-verified or independently corroborated by a separate server-side assessment. Learner-facing UI and the consent notice must disclose this limitation. Do not infer independence from a correct outcome alone.

### R42-F05 — Mastery status

Provide a deterministic, versioned mastery calculation. Initial states:

- `unassessed`
- `introduced`
- `emerging`
- `developing`
- `secure`
- `needs_review`

A concept can be `needs_review` as a scheduling state without erasing its historical `secure` evidence. Keep status and review due state conceptually separate.

The secure threshold must preserve the existing contract: at least two distinct independent correct checks for the exact concept. Distinct means different assessment items or meaningfully changed contexts, not duplicated requests. Once this threshold has been met, a later incorrect, partial or supported attempt must not erase the historical secure evidence; represent the renewed need for practice through a separate `review_status: needs_review` state and due timestamp. Mastery status and review scheduling remain separate. Delayed retention is recorded only after a genuine later assessment with its actual timestamp.

### R42-F06 — Mastery explanation

Every mastery snapshot should be explainable through evidence IDs, counts, timestamps, and algorithm version. Do not show opaque numeric mastery percentages in R42 unless their meaning and validation are defined. Prefer plain statuses and evidence summaries.

### R42-F07 — Review scheduling

Implement an initial deterministic spaced-review policy that uses actual attempt outcomes and elapsed time. The initial schedule may use configurable review intervals (for example, 1, 3, 7 and 14 days) as a starting policy, but these intervals are product parameters—not claims of optimality or proven retention. A successful independent review may lengthen the interval; an incorrect or heavily supported review may shorten it or trigger reteaching. Record the rule version and why an item is due.

### R42-F08 — Pathway linkage

Link existing pathway modules to goals and concepts where reliable IDs are available. Do not regenerate, replace or invalidate an existing pathway merely to make it fit the new schema. Preserve the current pathway object contract.

### R42-F09 — Misconception continuity

Keep the existing misconception normalization and state shape. Link a misconception to supporting evidence events in the new record, but never turn an AI-generated hypothesis into a durable learner trait. Allow a misconception to be resolved, superseded or re-opened when later evidence changes the interpretation.

### R42-F10 — Review queue

Return a bounded list of the learner's due and upcoming review items, with reason, concept, due date and prior evidence. The initial upcoming horizon is 14 calendar days from the server request time; return due-now and upcoming items separately, with explicit counts and the horizon. Keep the queue dismissible and learner-controlled.

### R42-F11 — Compact Ask workspace

Preserve the conversation as the primary interaction area. Put learning status in a compact strip and make Insights, Pathway, Diagnostic/Readiness, Mastery/Review, Resources and Documents available as collapsible or otherwise non-obstructive panels. The panels must not cover the conversation or interfere with mobile input, scrolling or popovers.

Do not hardcode an unverified screenshot or make assumptions about the current root dashboard's exact DOM. Inspect the complete deployed source before UI implementation.

### R42-F12 — Cross-session continuity

Retrieve the learner's authorized goal and learning summary on a new session. Send only the bounded, relevant learning context to the existing tutor. Do not inject the entire evidence history into every model prompt.

### R42-F13 — Data portability

Provide a user-authorized export containing goals, concepts, evidence summaries and review state. Avoid exporting secrets or internal operational logs.

### R42-F14 — Deletion and retention

Provide an authenticated deletion workflow with clear scope and confirmation. Deletion must account for related events, aggregates, review items, exports and retention obligations. Do not silently retain raw learner responses in a hidden table.

### R42-F15 — Accessibility and language

Use semantic labels, keyboard support, visible focus, adequate contrast, reduced-motion behavior and responsive layouts. Respect explicitly selected interface/learning language. Do not treat dialect, accent, response speed or fluency as intelligence.

---

## 6. Learning evidence and mastery rules

### 6.1 Evidence hierarchy

Use the strongest available evidence in this order:

1. A distinct independent response to an appropriate assessment/check.
2. A later independent retrieval or transfer check.
3. An independent learner-produced output scored against explicit criteria.
4. Supported performance after a hint, scaffold or worked example.
5. Recognition, confidence statement or self-report.
6. Attendance, time, clicks, streaks or conversation volume.

Only appropriate evidence may change a mastery status. Lower-ranked activity can inform teaching but cannot substitute for independent demonstration.

### 6.2 Independence rules

A check is independent only when the learner produced the response without answer disclosure, a hint, scaffold, worked example for that same check, or another form of material assistance. If support is ambiguous, record `not_assessed` or `supported`, not independent.

### 6.3 Distinct check rules

- Same answer replayed or duplicated request: not distinct.
- Same item with trivial wording changes: not distinct.
- Same concept with changed values, representation or relevant context: may be distinct when it genuinely tests the same construct.
- Near-transfer check: a related context that preserves the concept.
- Far-transfer check: a new domain or context requiring careful verification of the concept mapping.

### 6.4 Contradictory evidence

Do not permanently downgrade a learner from one slip or ambiguous prompt. A later incorrect independent check may mark a concept for review, but the evidence history remains intact. Keep a transparent explanation of the current status calculation.

### 6.5 No false precision

R42 does not claim psychometric validity, a formal grade, an IQ score, a percentage mastery score, a prediction of future achievement or long-term retention without a separately validated assessment framework.

---

## 7. Privacy, safety and trust requirements

- All learner records are disabled by default and scoped to the authenticated user.
- The authenticated identity must be derived server-side from a validated JWT, never trusted from a client-supplied `user_id`.
- Consent is purpose-specific and stored as append-only server-side grant/withdraw events; it is not inferred from ordinary Terms acceptance or user-editable metadata.
- A server-verified eligibility decision and current self-consent event must both be present before evidence writes or reads are authorized. Parent-managed child accounts remain excluded pending a separate reviewed guardian pathway.
- Never place service-role credentials, provider API keys or secrets in browser code or exported learning data.
- Do not store full chat transcripts or raw document text as learning evidence by default.
- Prefer compact structured evidence. Any optional storage of learner response excerpts needs an explicit product purpose, retention rule and user-facing disclosure.
- Keep diagnostic and misconception language neutral, revisable and tied to work rather than personal traits.
- Do not infer age, disability, neurodivergence, mental health status, family circumstances or sensitive attributes.
- Before extending the system to Pre-K/younger learners, establish the required guardian/consent, age-appropriate privacy, deletion and data-minimization controls. R42 must not assume these conditions are already satisfied.
- Log administrative access and sensitive data export/deletion operations without logging secrets or response content.
- Preserve current authentication, entitlements, quotas, PayPal and administrator controls.

---

## 8. Performance and AI-cost requirements

- Routine evidence capture and mastery calculation must be deterministic application/database operations, not extra LLM calls.
- Batch events per meaningful turn; do not issue one database request per UI event.
- Keep a small bounded learner summary for model context.
- Fetch detailed records only when the learner opens the relevant panel or begins a relevant task.
- Do not increase model size or output tokens by default.
- Do not retry an equivalent AI request merely to validate a routine response.
- Keep AI-provider errors distinguishable from database, authentication and quota errors.
- Establish measured frontend and database performance baselines before setting numerical performance targets.

---

## 9. Release acceptance criteria

R42 is not releasable until all of the following are demonstrated.

### Functional

- Existing Ask modes and intents continue to work.
- Interactive lessons, pathway, diagnostic and misconception repair preserve their contracts.
- Evidence is created only for meaningful learning events.
- Duplicate events are idempotently rejected.
- Consent grant/withdraw actions are authenticated, server-derived, idempotent and recorded append-only with notice version/hash and eligibility reference.
- The newest consent event and trusted withdrawal deny marker gate both event writes and learner-record reads.
- Supported and independent attempts remain distinguishable.
- Secure mastery requires two distinct independent correct checks for the same concept.
- A delayed-retention claim requires a genuinely later assessment.
- Review due dates and explanations are deterministic and inspectable.
- Pathway and misconception history remains readable.
- User can inspect, export and request deletion of their record.

### Security and privacy

- Cross-account read tests fail.
- Cross-account write attempts fail.
- Forged `user_id` values are ignored or rejected.
- Service-role secrets are absent from browser artifacts and logs.
- Raw chat/document content is not stored by default.
- Export and deletion actions require authenticated ownership checks.
- Child/guardian gates are not bypassed.

### Compatibility

- Existing 14-field `EM_STATE` structure is unchanged.
- Existing request flags, modes, intents and provider routing remain compatible.
- Existing subscriptions, daily quota and PayPal checks remain intact.
- Classic workspace and its support files remain intact.
- Existing lesson progress and import/export behavior are regression-tested.

### UX and reliability

- Chat remains the primary surface.
- No panel covers the composer or blocks mobile controls.
- Keyboard navigation and visible focus work.
- Loading, empty, error, stale and offline states are clear.
- Learner can dismiss/postpone review and continue another topic.
- Provider failures do not erase a learner's prior evidence.
- Repeated submission does not duplicate events.

### Delivery

- CI validates source and tests.
- Preview database and frontend are isolated from production.
- The exact preview Edge Function source hash and JWT setting are recorded.
- Production deployment occurs only after explicit release approval.
- Rollback instructions are tested and backward compatibility is preserved.

---

## 10. Success measures

Measure outcomes that can be supported by application evidence:

- Percentage of eligible assessed turns producing a valid event.
- Duplicate-event rejection rate.
- Percentage of mastery statuses with inspectable supporting evidence.
- Correct application of the independence and two-check rules.
- Review queue completion and subsequent independent performance (descriptive, not causal proof).
- Cross-session continuity success.
- Cross-account isolation test results.
- Tutor response latency and additional record-service latency.
- Mobile task completion and panel-obstruction defects.
- Provider request count and token usage per task.

Do not use engagement volume as the primary success measure. Do not advertise learning gains until a suitable evaluation supports them.

---

## 11. R42 delivery phases

| Phase | Deliverable | Release gate |
|---|---|---|
| R42.0 | Source/deployment reconciliation and baseline | Production source parity documented |
| R42.1 | Schema inventory and additive data model | Existing tables and ownership rules reconciled |
| R42.2 | Authenticated learning-record and consent services | Append-only consent ledger, explicit self-consent, withdrawal, eligibility gate, RLS/ownership and idempotency tests pass |
| R42.3 | Event capture and state projection | Existing tutor contracts unchanged; consent is checked server-side on each optional write/read |
| R42.4 | Mastery and review engine | Independent-evidence rules pass fixtures |
| R42.5 | Compact Ask workspace integration | Responsive and accessibility acceptance |
| R42.6 | Export, deletion and operational safeguards | Privacy and account-isolation tests pass |
| R42.7 | Preview acceptance and controlled release | Separate production authorization |

No phase may silently skip a gate. If a phase reveals that a required current feature or database table differs from the assumptions here, update the design before implementation.

---

## 12. Change-control decision

This document authorizes planning and implementation on the isolated R42 branch only. It does not authorize:

- Production merges or deployments.
- Live Supabase schema changes or function deployments.
- Authentication, RLS, billing, quota, PayPal or secret changes.
- Hostinger, DNS, SSL or CDN changes.
- Destructive migrations or deletion of existing data.

A separate release approval is required after the implementation diff, tests, preview evidence, data migration plan and rollback plan have been reviewed.

**R42 definition of done:** Ask Einstein can explain not only what it taught, but what the learner independently demonstrated, what remains uncertain, why a review is recommended, and what useful next step the learner chooses—without compromising privacy, existing functionality or the learner's agency.
