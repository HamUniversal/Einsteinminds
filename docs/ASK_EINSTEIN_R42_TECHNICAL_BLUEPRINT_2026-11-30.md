# Ask Einstein R42 — Technical Architecture & Implementation Blueprint

**Document status:** Technical design proposal; not an executable migration  
**Date:** 2026-11-30  
**Repository baseline:** `HamUniversal/Einsteinminds` at `332b42cebb46c7d1849173a723c839ac039856e6`  
**Development branch:** `feature/ask-einstein-r42-learning-intelligence`

> This file describes a proposed implementation. No SQL migration, frontend code, Edge Function, Supabase table, policy, secret or production configuration is changed by adding this document.

---

## 1. Architecture decision

Use an **evidence-led, additive architecture** around the existing tutor.

- Keep the current `agent` Edge Function as the teaching and response-generation service.
- Preserve its existing mode, intent, request-flag, response and 14-field `EM_STATE` contracts.
- Add a dedicated authenticated `learning-record` Edge Function for learner-record reads and writes, subject to schema inventory and design review.
- Add a deterministic, testable mastery/review service that calculates projections from persisted evidence. It must not call an LLM.
- Integrate the new service into the existing Ask workspace only after the full root frontend source and deployed UI are reconciled.
- Keep changes additive and compatible. Do not replace the current tutor or duplicate existing account/workspace/pathway tables.

### Proposed request flow

```text
Ask Einstein UI
    |
    +---- existing authenticated request ----> agent Edge Function
    |                                               |
    |                                               +--> existing configured AI provider
    |                                               |
    |                                               +--> current reply + existing learning_state
    |
    +---- authenticated evidence batch ----------> learning-record Edge Function
                                                     |
                                                     +--> append-only evidence events
                                                     |
                                                     +--> deterministic mastery projection
                                                     |
                                                     +--> review queue and learner summary
```

The two services are intentionally separate. A database write or summary failure must not erase or invalidate a valid tutor response. The UI must report a learning-record synchronization issue separately and offer a safe retry.

---

## 2. Mandatory discovery before schema implementation

The current GitHub source is not a complete schema inventory. Before writing SQL, obtain and review:

1. Current Supabase project identity and status.
2. All public and relevant private schema tables, columns, constraints and indexes.
3. RLS-enabled state and all policies for relevant tables.
4. Existing learning progress, profile, conversation, pathway, diagnostic, assessment, workspace and backup tables.
5. Existing triggers, views, RPCs and Edge Functions that read or write learning data.
6. Existing user deletion/export flows and retention behavior.
7. Production and preview Edge Function versions, JWT verification settings and source fingerprints.
8. Current frontend request payloads and handling of `learning_state`, lesson progress, backup/import/export and account state.

Use a read-only inventory first. No table should be created merely because this blueprint proposes a name. Reuse or extend a current table only if its semantics and security model genuinely match.

### R42.0 deployment parity — verified 2026-11-30

The live Supabase project `fxxjainrhtdezyzbqynn` was queried read-only on 2026-11-30.

- Production Edge Function `agent`: ACTIVE, version **62**, `verify_jwt=true`.
- Preview Edge Function `agent-tutor-preview`: ACTIVE, version **50**, `verify_jwt=true`.
- Both report the same deployed source fingerprint: `5f9bb5e79751acc2d518b0a6462634a78d2a3e84e548372cac52e4429366af45`.
- Both deployed `index.ts` files were retrieved; their 302,305-character source contents are identical.
- The deployed source is byte-for-byte identical to `supabase/functions/agent/index.ts` on GitHub `main` and on this R42 branch. The file's Git blob SHA is `590dfeaf239428caaa37b73c995df446f6b7eaf0`.
- The deployed source contains the R41 runtime and does not contain R42 implementation code.
- The active rollback function `agent-rollback-v45` is version 8, has JWT verification enabled, and retains the previously recorded rollback fingerprint `dff6f036496bdde1390669a246270cdad9e4ff73a623c077eb342d1ae18aa2f0`.

The November 28 v46 release record and the later v60 acceptance note are historical snapshots, not current deployment metadata. Treat the live version and source fingerprint above as authoritative until a later read-only check supersedes them. Version numbers alone are not source-parity evidence.

### R42.0 database inventory — verified read-only

- The project is ACTIVE_HEALTHY and runs PostgreSQL 17.
- The public schema currently has the existing platform tables, including `user_workspaces`; no dedicated `learning_goals`, `learning_concepts`, `learning_evidence_events`, `learning_mastery_snapshots` or `learning_reviews` tables were found.
- The current `user_workspaces` record contains the platform's Ask thread collection. Metadata-only inspection found 14 threads, 50 total messages, and a tutor-state object on each thread. One thread currently contains one mastery-ledger item; no persisted thread currently contains a learning pathway or diagnostic object. No message content or learner answers were read for this inventory.
- Each thread's tutor state supports `learningPath`, `diagnostic`, `misconceptions`, `masteryLedger`, and `masterySeen`. The top-level workspace `tutor` object is deliberately reset in the cloud payload; active per-conversation tutor state is stored inside `askThreads[].tutor`.
- The separate top-level `mastery` object has reward/progress-style fields (`amount`, `awardedAt`, `mb`, `mm`, `ws`). Do not mistake it for the tutor's concept-evidence ledger.
- The frontend ledger is bounded to 24 concepts per thread and up to 12 question-history records per concept. It tracks attempts, outcomes, independent correct checks, streaks and review-due timestamps. It marks a concept secure only after at least two consecutive independent correct checks. Review intervals are currently code-defined (4 hours after incorrect, 18 hours after partial, then 24/72/168/336 hours as independent correct streaks increase); these are existing application parameters, not validated universal learning-science constants.
- The frontend derives review context from concepts marked needs-practice or whose review time has arrived, and sends at most four compact concept summaries as `mastery_context` to the existing tutor function. The backend validates that bounded context and returns normalized `learning_state`; it does not itself append evidence events to a dedicated evidence table.
- For ordinary learner accounts, the cloud workspace payload preserves `askThreads` while clearing the duplicate top-level `chat` and `tutor` fields. The frontend uses `platform-api` actions `summary` and `workspace_save` to load and save the workspace after authenticating the user. Parent-managed child sessions intentionally synchronize only non-personal preferences and selected domain settings, not Ask transcripts or tutor records; preserve this privacy boundary.
- `user_workspaces` has RLS enabled and authenticated-user SELECT/INSERT/UPDATE/DELETE policies scoped to `auth.uid() = user_id`. The UPDATE policy includes both `USING` and `WITH CHECK`.
- Existing migrations include the user-workspace migration and the platform's other current migrations; no dedicated R42 learning-evidence migration exists.

**Architecture consequence:** the existing tutor ledger is real, per-conversation evidence—not a global learner record. R42 should aggregate compatible evidence across a learner's threads without confusing it with the platform reward ledger. Keep the existing per-thread ledger readable and backward-compatible. A normalized append-only evidence store remains a candidate for cross-thread aggregation, idempotency, auditability and concurrent updates, but only after the complete thread-save/load and parent-managed privacy paths are mapped. Do not backfill raw chat as evidence. Any migration must preserve existing workspace data and be preview-only until separately approved.

### Frontend source recovered; live deployment parity still pending

The complete GitHub root `index.html` was recovered through the repository blob endpoint:
- Blob SHA: `e766a8abeaa1a1e5d376aba700050f9d3bd39609`
- Size: 1,445,145 characters / 13,579 lines.
- It contains the existing Ask Einstein conversation controls, tutor status, Learning tools, Learning progress, Learning insights, Learning pathway and Diagnostic & readiness panels, plus the existing per-thread mastery and review logic.
- A fresh read-only inspection of `https://einsteinminds.com/` showed the same Ask Einstein panel structure.

The GitHub source is now sufficient for isolated R42 frontend development. However, the exact live Hostinger `public_html/index.html` and its referenced assets have not yet been exported and hash-compared with this GitHub blob. Before any production deployment, record that exact parity. Do not assume `classic/index.html` is the live dashboard source or overwrite production files without a verified backup and release gate.

---

## 3. Proposed data model

The names below are proposed logical names. During schema reconciliation, map them to existing tables where safe or choose a collision-free versioned name. Do not create duplicates.

### 3.1 `learning_goals`

One learner-owned learning objective.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key |
| `user_id` | uuid | Owner; derived from authenticated user on writes |
| `title` | text | Required, bounded |
| `subject_area` | text | Existing allowed subject key where possible |
| `learner_level` | text | Optional; explicit learner-supplied value |
| `objective` | text | Outcome statement, bounded |
| `curriculum_ref` | text nullable | Only a verified identifier; no implied official alignment |
| `status` | text | active, paused, completed, archived |
| `created_at`, `updated_at` | timestamptz | Server-set |

Indexes: owner/status/updated time. Enforce bounded text lengths and valid status values. A goal must not require a diagnosis, birth date or school identity.

### 3.2 `learning_concepts` (shared taxonomy)

A controlled concept catalogue with stable concept keys, subject area, canonical title, concise description and optional aliases/prerequisite relationships. This is not user data. Keep provenance and version explicit. Do not pretend an internally authored concept map is an official curriculum.

### 3.3 `learning_goal_concepts`

Associates a goal with concepts in a meaningful order.

Suggested fields: `id`, `user_id`, `goal_id`, `concept_id`, `sequence`, `relationship_type`, `status`, `created_at`.

Relationship examples: prerequisite, target, related, transfer. Enforce that a goal-concept association belongs to the same user as the goal.

### 3.4 `learning_evidence_events` (append-only)

This is the source of truth for assessed activity.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Event ID |
| `user_id` | uuid | Owner |
| `goal_id` | uuid nullable | Must be owner's goal |
| `concept_id` | uuid nullable | Controlled concept, when known |
| `event_type` | text | Controlled event vocabulary |
| `outcome` | text | Correct, partial, incorrect, not_assessed |
| `independence` | text | independent, supported, unknown |
| `support_level` | text | none, cue, hint, scaffold, worked_example, full_solution, unknown |
| `assessment_key` | text nullable | Stable assessment identity |
| `context_key` | text nullable | Distinguishes meaningful changed contexts |
| `occurred_at` | timestamptz | Event time supplied only within allowed bounds; otherwise server time |
| `source` | text | tutor_check, diagnostic, pathway, review, learner_output |
| `schema_version` | integer | Event contract |
| `idempotency_key` | text | Unique per user and logical event |
| `metadata` | jsonb | Strict allowlist; no raw chat/document text by default |
| `created_at` | timestamptz | Server-set |

Required constraints:

- Unique `(user_id, idempotency_key)`.
- Outcome, independence, support and source use explicit allowlists.
- Event ownership is always validated against the JWT-derived user.
- No client-supplied user ID may override the authenticated identity.
- Events are append-only to application clients; corrections use a superseding event or a controlled server-side correction flow.
- No full conversation transcript, raw document extract, provider token, API key or secret in metadata.
- Keep metadata size bounded and reject unknown sensitive fields.

### 3.5 `learning_mastery_snapshots` (derived projection)

A recomputable view of the learner's current evidence for a concept.

Suggested fields:

- `user_id`, `goal_id`, `concept_id`
- `status` (unassessed, introduced, emerging, developing, secure)
- `independent_correct_count`
- `independent_partial_count`
- `independent_incorrect_count`
- `supported_attempt_count`
- `last_independent_evidence_at`
- `last_any_evidence_at`
- `last_assessment_key`
- `last_context_key`
- `next_review_at`
- `calculation_version`
- `updated_at`

Use a unique key over owner, goal and concept. Store source evidence IDs or expose them through a bounded query so each status is explainable. This is derived state; the event log remains authoritative.

### 3.6 `learning_reviews`

Represents a scheduled retrieval/review opportunity.

Suggested fields: `id`, `user_id`, `goal_id`, `concept_id`, `due_at`, `status` (due, completed, postponed, dismissed, superseded), `reason_code`, `source_snapshot_version`, `created_at`, `completed_at`.

Enforce owner consistency. Review completion must point to a new evidence event. Dismissal/postponement must not alter past mastery evidence.

### 3.7 Do not duplicate existing path/diagnostic state

The existing `EM_STATE` nested shapes for `learningPath`, `diagnostic` and `misconceptions` must remain exactly compatible. Existing application-owned storage may already persist these. The R42 schema must link to them or coexist until a deliberate migration is approved. Do not create another pathway or diagnostic table before the inventory proves it is needed.

---

## 4. Event contract

Initial event vocabulary:

- `goal_created`
- `lesson_started`
- `concept_introduced`
- `check_presented`
- `answer_assessed`
- `support_used`
- `misconception_observed`
- `misconception_repaired`
- `independent_check_passed`
- `pathway_module_evidenced`
- `review_scheduled`
- `review_completed`
- `review_postponed`
- `goal_status_changed`

Not every UI event is a learning event. A message without an assessment should not become an assessed evidence event.

### Example event (illustrative only)

```json
{
  "event_type": "answer_assessed",
  "goal_id": "server-validated-uuid",
  "concept_key": "physics.newtons-second-law",
  "outcome": "correct",
  "independence": "independent",
  "support_level": "none",
  "assessment_key": "assessment-item-uuid",
  "context_key": "changed-values-applied-problem",
  "source": "tutor_check",
  "schema_version": 1,
  "idempotency_key": "client-generated-unique-event-token"
}
```

This example must not be copied as production data or treated as a valid UUID. The server maps a trusted concept key to an approved concept record and verifies goal ownership.

### Idempotency

The frontend creates a unique idempotency key for one logical assessment event. Retries reuse that same key. The database unique constraint prevents duplicate evidence if the client retries after a network timeout.

---

## 5. Proposed Edge Function: `learning-record`

This is a proposed new function, not deployed.

### Security

- Require `Authorization: Bearer <access_token>`.
- Validate the token with Supabase Auth `getUser(token)`.
- Derive `user_id` from the returned authenticated user.
- Never trust `user_id` or role values in the request body.
- Keep service-role credentials server-side only.
- Recheck ownership for every referenced goal and record.
- Enforce request-size, batch-size and rate limits.
- Return minimal data and no secret values.
- Use the existing CORS allowlist pattern only after it is reviewed against current app origins.
- Do not weaken JWT verification.

### Proposed actions

Use a single POST endpoint with a strict action allowlist:

1. `summary` — bounded learner summary and active goal.
2. `append_events` — batch append of validated evidence events; idempotent.
3. `review_queue` — bounded due/upcoming review items.
4. `goal_upsert` — create/update an owned goal with a strict field allowlist.
5. `export` — prepare an authenticated export of the requesting user's data.
6. `delete_request` — initiate a scoped, confirmed deletion flow.

This action list is a design proposal. Implement only what the approved R42 phase needs. Export and deletion may warrant their own explicit endpoints and audit controls.

### Error contract

Use stable error codes, including:

- `AUTH_REQUIRED`
- `INVALID_SESSION`
- `INVALID_ACTION`
- `INVALID_EVENT`
- `OWNERSHIP_CHECK_FAILED`
- `DUPLICATE_EVENT` (or idempotent existing-event response)
- `RECORD_SERVICE_UNAVAILABLE`
- `QUOTA_OR_RATE_LIMIT`
- `EXPORT_NOT_READY`
- `DELETION_CONFIRMATION_REQUIRED`

Never collapse all failures into a generic AI-provider error. A learning-record outage must not be reported as a tutor-generation failure.

### Example summary response (illustrative)

```json
{
  "ok": true,
  "schema_version": 1,
  "active_goal": {
    "id": "goal-uuid",
    "title": "Understand Newton's laws",
    "subject_area": "physics"
  },
  "concept_summary": {
    "introduced": 3,
    "developing": 1,
    "secure": 1,
    "unassessed": 2
  },
  "review": {
    "due_count": 2,
    "next_due_at": "2026-12-01T00:00:00Z"
  }
}
```

This response is illustrative, not a claim about any live learner's records. Real responses must include enough evidence references to explain a displayed status.

---

## 6. Mastery calculation and review policy

### 6.1 Deterministic projection

The initial calculation must be a pure, testable function over an ordered list of validated events. Pin the calculation to a `calculation_version`.

Suggested initial policy:

- No meaningful learning event: `unassessed`.
- Concept was introduced but no assessment exists: `introduced`.
- Some correct evidence exists but independence/repeatability criteria are not met: `emerging` or `developing`, depending on the documented rule.
- At least two distinct independent correct checks for the exact concept, with no unresolved contradictory evidence under the approved policy: `secure`.
- A due review is represented separately as review status; do not silently erase the secure history.

Define exactly how partial/incorrect later attempts affect current status before implementation. Preserve all events and do not rewrite historical evidence.

### 6.2 Independence

A correct response is not independent if it follows a material hint, scaffold, answer disclosure or worked solution for that same check. Unknown support state must not be upgraded to independent.

### 6.3 Distinctness

An assessment is distinct only if the assessment key differs and the content/context is meaningfully different. Avoid duplicate questions being counted as two independent checks. Record the rule version used to determine distinctness.

### 6.4 Review algorithm

Start with a transparent, rules-based scheduler. Candidate intervals such as 1, 3, 7 and 14 days are initial configurable product parameters only. Tune them through measured outcomes and appropriate educational evaluation; do not describe them as scientifically optimal.

- Independent correct: consider a longer interval.
- Partial or supported correct: maintain or shorten interval and choose a fresh check.
- Independent incorrect: schedule earlier repair/re-teaching.
- No attempt: leave due and let the learner postpone.
- Dismissed: remove from the active queue without changing mastery.

Store `reason_code`, due date and policy version so the learner can inspect why something is suggested.

---

## 7. RLS and ownership model

All user-owned tables must have RLS enabled.

Baseline policy intent:

- Authenticated user may SELECT only rows where `user_id = (select auth.uid())`.
- Do not grant broad table access merely because a user is authenticated.
- Client direct INSERT/UPDATE/DELETE should be denied unless a narrowly scoped policy is proven necessary.
- Prefer validated Edge Function writes for append-only evidence, ownership checks and derived projections.
- Service-role usage bypasses RLS; every Edge Function write must therefore validate the bearer token and use the resulting user ID, not client-supplied ownership data.
- Foreign-key and transaction logic must ensure a goal, concept association, evidence event, snapshot and review belong to the same authenticated owner.
- Do not rely on hidden UI elements as authorization.
- Do not use user-editable `user_metadata` for admin authorization.
- Views must not accidentally bypass RLS; review the database-version-specific `security_invoker` behavior.
- Do not add `SECURITY DEFINER` as a shortcut for permission issues.

Required security tests include two test users with cross-account read/write attempts, forged owner fields, cross-goal references, unauthenticated requests and revoked/expired sessions.

---

## 8. Frontend integration blueprint

### 8.1 Information architecture

Keep the Ask conversation as the dominant surface. Proposed structure:

- **Header:** subject/goal context and compact session status.
- **Conversation:** existing message history and composer.
- **Learning strip:** current goal, concept and evidence status.
- **Collapsible panels:** Insights, Pathway, Diagnostic, Mastery/Review, Resources and Documents.
- **Mobile:** panels open as accessible sheets/drawers that do not cover the composer or trap focus.

Do not introduce a separate dashboard that duplicates the Ask workspace. Do not remove existing buttons or controls without a tested replacement and an explicit product decision.

### 8.2 Components (logical, not existing DOM IDs)

- `AskLearningHeader`
- `LearningStatusStrip`
- `LearningInsightsPanel`
- `PathwayPanel`
- `DiagnosticPanel`
- `MasteryConceptList`
- `ReviewQueuePanel`
- `LearningEvidenceDetail`

Use the actual UI framework and naming conventions found during source inspection. These names describe responsibilities only; they are not assumed to exist.

### 8.3 Data loading

- Load a compact summary on entering Ask or switching active goal.
- Load detailed evidence when the learner opens a detail panel.
- Batch evidence events after a meaningful assessment turn.
- Use optimistic UI only where duplicate/rollback handling is clear.
- Preserve the successful tutor response if record synchronization fails.
- Display a discreet sync status and retry using the same idempotency key.
- Do not transmit the entire learning history with every model request.

### 8.4 UX and accessibility

- Conversation must remain visible and usable.
- Never let Insights, Pathway or Diagnostic panels cover the composer.
- Consistent close button, click/tap outside and Escape behavior for popovers and sheets.
- Keyboard navigation, focus restoration, semantic labels and visible focus.
- Responsive layout and adequate touch targets.
- Support reduced-motion preferences.
- Avoid unexplained percentages, gamified pressure or judgemental status labels.
- Make it clear when evidence is insufficient.

---

## 9. Migration and rollout strategy

### Phase A — Read-only inventory

Capture current schema, policies, views, functions, existing learner state storage and production parity. Export a schema-only backup and verify the normal account backup process. No writes.

### Phase B — Data model review

Finalize table mapping, constraints, retention, event vocabulary and ownership. If an existing table already fulfills a role, document reuse rather than adding a duplicate.

### Phase C — Additive preview migration

Create migration using the Supabase migration workflow. Only additive tables/indexes/constraints and RLS policies. Do not backfill untrusted historical conversations as assessed evidence. Test on an isolated preview/development database.

### Phase D — Edge Function

Implement `learning-record` with strict JWT validation, server-derived owner, bounded action schema, idempotency and tests. Deploy only to the preview project/function environment and verify JWT settings and source hash.

### Phase E — Deterministic projection

Implement unit-tested pure functions for mastery status, evidence distinctness and review timing. Provide fixtures for edge cases. Store algorithm version. Ensure a recomputation produces the same result from the same events.

### Phase F — Frontend integration

First reconcile current deployed root homepage and source. Add the compact interface, event batching, summary display, retry handling and accessibility. Keep current Ask request path unchanged.

### Phase G — Acceptance

Run functional, ownership, security, migration, mobile, accessibility and performance tests. Compare existing Ask regression suite before and after. No test should consume paid provider tokens unless explicitly marked and approved.

### Phase H — Production

Only after an independent acceptance report and explicit release authorization:

1. Confirm backup and rollback point.
2. Apply approved additive migration.
3. Deploy exact preview-verified Edge Function source with JWT enabled.
4. Verify function source/version.
5. Deploy exact approved frontend package.
6. Smoke-test sign-in, Ask, interactive lesson, pathways, diagnostic, review, import/export, Supabase and PayPal-independent routes.
7. Monitor errors and data integrity.
8. Keep the previous Edge Function and frontend package available for rollback.

Rollback should disable new event writes or switch the UI to read-only summary mode without deleting event history. Do not automatically drop newly created tables as a rollback step.

---

## 10. Test plan

### Unit tests

- Event payload validation and allowlists.
- Idempotency and retry.
- Independence classification.
- Distinct assessment/context recognition.
- Two-independent-check secure threshold.
- Contradictory and later evidence.
- Delayed retention timestamp requirement.
- Review schedule and postponement.
- Mastery recomputation determinism.
- Existing `EM_STATE` normalization and marker cleaning.

### Integration tests

- JWT-authenticated event append.
- Server-derived `user_id`.
- Owner/goal/concept relationship checks.
- Summary retrieval and pagination.
- Review queue retrieval.
- Export and deletion flows.
- Database unavailable/service unavailable behavior.
- Event-write failure does not invalidate a successful tutor response.

### Regression tests

- All current modes and intents.
- Teach mode and all three explicit request flags.
- Learning pathway object and cursor.
- Diagnostic item/status normalization.
- Misconception merge behavior.
- Role-play exchange counting and debrief.
- R40 task detection.
- R41 self-regulation task detection.
- Provider capacity and fallback handling.
- Resource search statuses and provider metadata enrichment.
- Document context boundaries.
- Quota, entitlement, authentication and CORS protections.

### UX acceptance

- No learning panel obstructs the chat composer.
- Mobile chat remains scrollable with keyboard open.
- Empty, loading, error, stale and offline states are understandable.
- A learner can dismiss a recommendation and continue another subject.
- Status explains the evidence and does not imply a formal grade.
- Export/delete controls are accessible and scoped to the authenticated account.

### Performance acceptance

Record before/after:

- Ask response latency (provider time versus app overhead).
- Learning-record read/write latency.
- Database query count per Ask turn.
- Frontend load and interaction metrics.
- Mobile/desktop layout regressions.
- Provider calls and tokens per task.

No 100/100 PageSpeed score is guaranteed. Optimize measured bottlenecks and preserve functionality.

---

## 11. Implementation task map

| ID | Task | Dependency | Done when |
|---|---|---|---|
| R42-001 | Production/source parity report | None | Live versions and hashes reconciled |
| R42-002 | Supabase schema/policy inventory | R42-001 | Existing records and RLS mapped |
| R42-003 | Event vocabulary/schema design | R42-002 | Approved data contract |
| R42-004 | Additive migration (preview only) | R42-003 | Constraints/RLS tests pass |
| R42-005 | Learning-record Edge Function | R42-004 | JWT/ownership/idempotency pass |
| R42-006 | Mastery projection library | R42-003 | Deterministic fixtures pass |
| R42-007 | Review scheduler | R42-006 | Transparent rule/version tests pass |
| R42-008 | Frontend source reconciliation | R42-001 | Full root app source reviewed |
| R42-009 | Compact Ask workspace | R42-005, R42-006, R42-008 | Desktop/mobile acceptance passes |
| R42-010 | Export and deletion | R42-004, R42-005 | Scope, audit and privacy tests pass |
| R42-011 | Full regression and preview acceptance | R42-001–010 | Release checklist passes |
| R42-012 | Production release proposal | R42-011 | Separate approval package ready |

---

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Production/source mismatch | Reconcile deployed source and exact hashes before work |
| Duplicate learner tables | Inventory and map current schema first |
| Unsupported mastery claims | Deterministic rules; evidence IDs; explainable status |
| Duplicate events on retry | Unique idempotency key per user |
| Cross-account leakage | RLS plus server-side ownership checks and negative tests |
| Raw learner data overcollection | Store structured evidence only by default |
| Child privacy exposure | Guardian/consent gate before child-data expansion |
| Extra provider cost/latency | No extra model call for persistence or scoring |
| UI regressions | Full source inspection; isolated preview; responsive regression |
| Migration rollback damage | Additive migrations; disable feature rather than delete evidence |
| False curriculum claims | Provenance and official-source verification |
| Provider outage | Separate tutor response from record sync; retry-safe batching |

---

## 13. Explicit implementation boundaries

This blueprint does not authorize or implement:

- Live database migrations.
- RLS/policy modifications.
- Edge Function deployment.
- Production frontend changes.
- New model providers or provider keys.
- Supabase Auth or JWT changes.
- Subscription, quota, PayPal or administrator changes.
- Hostinger, DNS, SSL, CDN or Node.js changes.
- Importing old conversations as verified assessment evidence.
- Automatic child-data collection.

The first engineering action after this planning branch is a read-only source, schema and deployment reconciliation report. The migration and code phases start only after that report resolves the existing state and compatibility assumptions.

**Technical definition of done:** every displayed learning status can be traced to authenticated, deduplicated evidence; every write is owner-scoped; the tutor remains compatible; the interface remains usable; and the entire release can be previewed and rolled back without deleting prior learner history.
