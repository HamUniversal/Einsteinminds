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

## 3. R42.1 minimal data model decision

R42.0 found that Ask Einstein already stores per-thread tutor state and a bounded per-thread mastery ledger inside `user_workspaces.state.askThreads[].tutor`. The current root frontend has working pathway, diagnostic, misconception and review behavior. R42 must extend that system rather than recreate it.

**Initial R42.1 schema scope: one new append-only table only — `learning_evidence_events`.**

Do not create separate `learning_goals`, `learning_concepts`, `learning_goal_concepts`, `learning_mastery_snapshots` or `learning_reviews` tables in the first R42 migration. Those are deferred options, not initial requirements:
- Goals and pathways remain in the existing per-thread `learningPath` object.
- Diagnostics and misconceptions remain in their existing per-thread objects.
- Concept names are captured as bounded canonical text plus a deterministic concept key; a shared taxonomy is deferred until it has real reviewed content and provenance.
- Mastery and review status are deterministic projections from events, not independently editable records.
- Review queue entries are derived from evidence timestamps and the approved scheduler, not stored as duplicate rows.

### 3.1 `learning_evidence_events` (append-only source of assessed evidence)

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Server-generated primary key |
| `user_id` | uuid | Derived from validated authenticated user; never trusted from request body |
| `thread_id` | text | Existing Ask thread identifier; bounded, opaque |
| `path_id` | text nullable | Existing `learningPath.pathId` when present; no new goal table |
| `subject_area` | text | Existing allowed subject key |
| `concept_key` | text | Server-normalized stable key derived from subject and canonical concept |
| `concept` | text | Bounded canonical concept label |
| `event_type` | text | check_assessed, diagnostic_item_assessed, review_attempt_assessed, transfer_check_assessed, learner_output_assessed |
| `outcome` | text | correct, partial, incorrect |
| `independence` | text | independent, supported, unknown |
| `support_level` | text | none, cue, hint, scaffold, worked_example, full_solution, unknown |
| `assessment_key` | text | Stable fingerprint for the distinct check; not raw question text |
| `context_key` | text nullable | Fingerprint for a meaningful changed problem/context |
| `attempt_key` | text | Unique identity for this learner attempt; retries of the same network request reuse it |
| `occurred_at` | timestamptz | Server timestamp; do not trust arbitrary client timestamps |
| `source` | text | tutor_check, diagnostic, review, transfer, learner_output |
| `schema_version` | integer | Starts at 1 |
| `evidence_note` | text nullable | Optional short non-sensitive note; never raw transcript or document extract |
| `created_at` | timestamptz | Server-set |

Required constraints:
- Unique `(user_id, attempt_key)` for request idempotency.
- Index `(user_id, subject_area, concept_key, occurred_at DESC)` for cross-thread projections.
- Index `(user_id, occurred_at DESC)` for bounded learner history/export.
- Strict allowlists for subject, event type, outcome, independence, support and source.
- Bounded thread, concept, key and evidence-note lengths.
- No raw learner answers, full questions, transcripts, uploaded documents, provider tokens, API keys or secrets.
- Events are append-only to application clients. Corrections are represented by a superseding event or controlled server-side correction flow.
- No client-supplied `user_id` or role can override authenticated identity.

### 3.2 Deferred logical projections — no additional tables

The deterministic service returns:
- **Concept mastery:** current evidence status, distinct independent correct count, recent outcomes, evidence timestamps and explanation.
- **Review queue:** due/upcoming concepts, due reason, last outcome and next recommended action.
- **Pathway progress:** existing pathway modules reconciled against the cross-thread concept projection where concept keys match.
- **Learning summary:** a compact cross-thread view that does not conflate chat activity with learning evidence.

These projections are recomputable from the event table. They may be cached in memory per request; do not add snapshot/review tables unless measured performance or product requirements justify them.

### 3.3 Compatibility with existing state

- Preserve the exact 14-field `EM_STATE` contract and all current `learningPath`, `diagnostic`, `misconceptions`, `masteryLedger` and `masterySeen` structures.
- Keep per-thread ledgers readable and writable during the transition. They remain the compatibility/fallback source for existing threads.
- New evidence events are emitted only for meaningful assessed learner responses, not for every message, lesson start, AI explanation or click.
- Do not automatically backfill raw chat as evidence. Any later migration of legacy `questionHistory` entries requires a documented mapping and a dry-run comparison; unknown support/assessment semantics must remain unknown.
- Preserve the parent-managed-child rule: Ask transcripts and tutor records are not cloud-synchronized for that account type without a separately reviewed guardian-consent and data-governance design.

---

## 4. Event contract

Only assessed learner performance becomes an evidence event. A message, lesson start, AI explanation, click, confidence statement or pathway view is not evidence of learning by itself.

Initial event vocabulary:
- `check_assessed`
- `diagnostic_item_assessed`
- `review_attempt_assessed`
- `transfer_check_assessed`
- `learner_output_assessed`

Each event must carry a controlled outcome, independence state and support level. If no response was assessed, do not create an event.

### Example event (illustrative only)

```json
{
  "thread_id": "opaque-ask-thread-id",
  "path_id": "existing-path-id-or-null",
  "subject_area": "physics",
  "concept": "Newton's second law",
  "event_type": "check_assessed",
  "outcome": "correct",
  "independence": "independent",
  "support_level": "none",
  "assessment_key": "stable-check-fingerprint",
  "context_key": "changed-values-problem-fingerprint",
  "attempt_key": "unique-attempt-id",
  "source": "tutor_check",
  "schema_version": 1
}
```

The example is illustrative, not production data. The server validates the subject and event vocabulary, normalizes the concept key, derives the user ID and sets the event timestamp. The assessment/context keys are fingerprints; never persist raw prompt or learner-answer text merely to establish distinctness.

### Idempotency and distinctness

- A network retry of the same learner attempt reuses `attempt_key`; the unique constraint makes it idempotent.
- A genuine new attempt gets a new `attempt_key`.
- A retry on the same assessment may create a new event for audit purposes but does not count as a second distinct check.
- A distinct independent check requires a different `assessment_key` and a meaningfully different question/context fingerprint.
- The current frontend fingerprints the prior assistant question text alone. R42 should strengthen this with a context fingerprint so a repeated generic wording cannot accidentally collapse or inflate evidence across different tasks.
- Do not store raw learner responses or full assistant questions in the event table by default.

---

## 5. Proposed Edge Function: `learning-record`

This is a proposed new function, not deployed.

### Security

- Require `Authorization: Bearer <access_token>`.
- Validate the token with Supabase Auth `getUser(token)`.
- Derive `user_id` from the returned authenticated user.
- Never trust `user_id` or role values in the request body.
- Prefer a JWT-scoped database client so RLS applies; if a service-role client is used, explicitly re-check the authenticated owner for every operation.
- Keep service-role credentials server-side only.
- Enforce request-size, batch-size and rate limits.
- Return minimal data and no secret values.
- Review the existing app-origin CORS allowlist before deployment; do not weaken JWT verification.

### Proposed actions

Use a single POST endpoint with a strict action allowlist:
1. `summary` — compact cross-thread concept summary and evidence counts.
2. `append_events` — batch append of validated evidence events; idempotent.
3. `review_queue` — bounded due/upcoming review items derived from evidence.
4. `export` — authenticated export of the requesting user's evidence records.
5. `delete_request` — initiate a scoped, confirmed deletion flow.

No `goal_upsert` action is needed in the first R42 release because the existing pathway object remains the goal/path source. Export and deletion must be scoped, auditable and tested independently. A learning-record outage must not invalidate or discard a successful tutor response.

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

Never collapse all failures into a generic AI-provider error.

### Example summary response (illustrative)

```json
{
  "ok": true,
  "schema_version": 1,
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

This response is illustrative, not a claim about any live learner's records. Real responses must include bounded evidence references and a plain-language reason for each displayed status.

---

## 6. Mastery calculation and review policy

### 6.1 Deterministic projection

The initial calculation must be a pure, testable function over ordered, validated events. Pin the calculation to a `calculation_version`.

Preserve the current application standard:
- No meaningful learning evidence: `unassessed`.
- Concept introduced but not assessed: `introduced`.
- Some correct evidence without repeatable independent checks: `developing`.
- At least two distinct, consecutive independent correct checks for the exact concept: `secure`.
- A later incorrect or partial independent attempt may change the current status according to the documented sequence; it must never delete earlier evidence.
- `secure` is not a formal grade or a claim of long-term retention.
- Delayed retention is reported only when an actual later attempt exists and its timestamp proves the delay.

Do not use chat volume, completion count, confidence, AI-generated explanations or supported success as mastery evidence.

### 6.2 Independence

A correct response is not independent if it follows a material hint, scaffold, answer disclosure or worked solution for that same check. Unknown support state must not be upgraded to independent. Only a correct response with the existing tutor's explicit `independentCheck === true` can qualify as independent evidence.

### 6.3 Distinctness

A distinct check must have a different assessment fingerprint and meaningfully different task/context. The current frontend hashes the concept and prior assistant question text; it stores only the hash, outcome, independence flag and timestamp in the bounded question history. R42 adds a context fingerprint so repeated generic wording cannot accidentally count as separate evidence, while genuine changed-value or changed-context problems can.

A repeated attempt on the same assessment can be stored as a separate append-only attempt event, but it must not count as another distinct check.

### 6.4 Review algorithm

Preserve the current review schedule as the R42.1 baseline rather than introducing arbitrary new intervals:
- Incorrect: 4 hours.
- Partial: 18 hours.
- Independent correct streak 1: 24 hours.
- Independent correct streak 2: 72 hours.
- Independent correct streak 3: 168 hours.
- Independent correct streak 4 or more: 336 hours.

These are existing product parameters, not scientifically optimal intervals. Keep them configurable and versioned. Do not change them in the first migration. Any later tuning requires measured outcomes and appropriate educational evaluation.

- Independent correct: consider a longer interval.
- Partial or supported correct: maintain or shorten the interval and choose a fresh check.
- Independent incorrect: schedule earlier repair/re-teaching.
- No attempt: leave due and let the learner postpone.
- Dismissed: remove from the active queue without changing mastery.

Return the reason code, due date and policy version so the learner can inspect why something is suggested.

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

Implement `learning-record` and `learning-record-consent` with strict JWT validation, server-derived owner/actor, bounded action schemas, idempotency, a server-only append-only consent ledger, grant/withdraw handling and tests. Deploy only to an isolated preview environment after migration and verify JWT settings and exact source hashes.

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

- Event payload validation, size limits and allowlists.
- Idempotency: a retried network request creates no duplicate attempt.
- A genuine retry on the same assessment is stored but does not count as a second distinct check.
- Same wording in a genuinely changed context produces a distinct context fingerprint.
- Same assessment repeated across two threads is not counted twice.
- Independence classification: hints, scaffolds, examples and answer reveals never count as independent.
- Two distinct, consecutive independent correct checks are required for secure status.
- A later partial/incorrect result changes the current projection without deleting prior evidence.
- Delayed retention is never claimed without an actual later attempt and timestamp.
- Existing 4h/18h/24h/72h/168h/336h review schedule is preserved in the first R42 release.
- Mastery recomputation is deterministic and versioned.
- Legacy per-thread ledger aggregation is bounded, deduplicated and backward-compatible.
- Existing `EM_STATE` normalization and marker cleaning remain unchanged.

### Integration tests

- JWT-authenticated consent grant/withdraw and evidence append with server-derived user/actor identity.
- Consent notice version/hash, trusted eligibility reference, UUID idempotency and repeated-request handling.
- Withdrawal deny-marker behavior when the audit append fails, plus stale idempotent replay after a newer grant.
- Authenticated evidence append and server-derived `user_id`.
- Cross-user isolation for reads, appends, exports and deletion requests.
- Thread ownership and bounded concept/event fields.
- Summary retrieval, pagination and review queue.
- Export and deletion flows.
- Database unavailable/service unavailable behavior.
- Event-write failure does not invalidate a successful tutor response or lose the assistant reply.
- Parent-managed child accounts do not send Ask transcripts or tutor records to the cloud evidence service without the separately approved guardian-consent design.
- Cloud sync failure and retry do not silently discard Ask thread state.

### Regression tests

- All current modes and intents.
- Teach mode and all three explicit request flags.
- Learning pathway object and cursor.
- Diagnostic item/status normalization.
- Misconception merge behavior.
- Per-thread tutor state, conversation switching and resume after refresh.
- Existing import/export and backup behavior.
- Role-play exchange counting and debrief.
- R40 task detection.
- R41 self-regulation task detection.
- Provider capacity and fallback handling.
- Resource search statuses and provider metadata enrichment.
- Document context boundaries.
- Quota, entitlement, authentication, JWT and CORS protections.
- Existing PayPal, account, settings and non-Ask routes remain untouched.

### UX acceptance

- Existing panels are reorganized into a compact, consistent learning-tools surface.
- No learning panel obstructs the chat composer or hides the active conversation.
- Mobile chat remains scrollable with keyboard open and panels become compact sheets or inline disclosures.
- Keyboard, focus, Escape, outside-click, reduced-motion and screen-reader behavior work.
- Empty, loading, error, stale and offline states are understandable.
- A learner can dismiss a recommendation and continue another subject.
- Status explains the evidence and does not imply a formal grade or durable retention without evidence.
- Export/delete controls are accessible and scoped to the authenticated account.

### Performance acceptance

Record before/after:

- Ask response latency (provider time versus app overhead).
- Learning-record read/write latency.
- Database query count per Ask turn.
- Frontend load and interaction metrics.
- Mobile/desktop layout regressions.
- Provider calls and tokens per task.

Do not add a provider call to calculate mastery or validate routine responses. No 100/100 PageSpeed score is guaranteed. Optimize measured bottlenecks and preserve functionality.

---

## 11. Implementation task map

| ID | Task | Dependency | Done when / current state |
|---|---|---|---|
| R42-001 | Production/source parity report | None | **Complete 2026-11-30:** live agent/preview versions and source fingerprints reconciled |
| R42-002 | Supabase schema/policy inventory | R42-001 | **Complete 2026-11-30:** workspace state, existing tutor ledger, migrations and RLS mapped read-only |
| R42-003 | Minimal event contract | R42-002 | **Design documented:** one append-only evidence table; no duplicate goals/path/diagnostic/mastery tables |
| R42-004 | Additive migration (preview only) | R42-003 | **SQL proposal committed** at `supabase/r42/learning_evidence_events.sql`, including the server-only append-only consent-event ledger; proper CLI migration generation and isolated database validation are pending |
| R42-005 | Learning-record Edge Function | R42-004 | **Source committed** at `supabase/functions/learning-record/index.ts`; JWT/RLS-scoped summary, review and export actions; reader checks the latest consent ledger event through a separate server-side client while evidence rows remain read through caller JWT/RLS; not deployed |
| R42-013 | Consent ledger and server-side workflow | R42-004 | **Branch source committed** at `supabase/functions/learning-record-consent/index.ts`; authenticated status/grant/withdraw actions, idempotency, policy/notice-hash gate, trusted eligibility reference, append-only ledger and withdrawal deny-marker fail-safe; CI type-check added; enrollment switch and notice hash are not configured; not deployed |
| R42-006 | Cross-thread mastery projection | R42-003 | **Shared deterministic projection committed**; stable tie-breaking uses assessment time, server-created time and event ID; full-history reader pages 500 rows at a time against a fixed snapshot; projections fail closed above 5,000 events |
| R42-007 | Review scheduler | R42-006 | **Existing R41 schedule preserved** in the projection; no interval changes |
| R42-008 | Frontend source reconciliation | R42-001 | **GitHub root source recovered and patched** to send the active thread ID; exact Hostinger file/hash parity remains a pre-deployment gate |
| R42-009 | Compact Ask workspace | R42-005, R42-006, R42-008 | **Gated branch UI integration committed:** Settings exposes an explicit, unchecked consent action only when the server returns verified eligibility plus a notice text/hash match and enabled enrollment flag; Ask fetches cross-thread summary only for active consent and review queue only when its mastery panel is opened. Ineligible, unconfigured, unavailable and supervised-child cases remain hidden. Hosted preview and manual accessibility acceptance remain pending |
| R42-010 | Export and deletion | R42-004, R42-005 | **Read-only evidence export implemented** with stable `snapshot_at` pagination; account-level deletion remains deferred pending retention/consent policy |
| R42-011 | Full regression and preview acceptance | R42-001–010 | **GitHub Actions validation passed on PR #18 (run #64, 2026-11-30):** Deno check of the new learning-record Edge Function/shared helper, release-file/JavaScript validation, R41 tutor regression and expanded R42 evidence/consent/pagination tests all succeeded. Netlify deploy-preview status also succeeded. Full type-check of the existing `agent` file is not clean due unrelated legacy diagnostics; the R42 state-union access was safely narrowed. Supabase preview integration remains blocked by the current plan |
| R42-012 | Production release proposal | R42-011 | Not started; separate approval package required |


**Preview environment gate:** the Supabase organization is confirmed on the **Free** plan and its project lists only the existing `main` branch. No isolated preview branch was created and no branch charge was started. Do not apply the SQL proposal or deploy either new Edge Function to production as a substitute.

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


---

## 14. R42.1 GitHub-only validation addendum — 2026-11-30

The R42.1 isolated branch received a follow-up correctness pass after identifying that the initial read endpoint calculated projections from a single 500-row page. The implementation now:

- Loads the learner's entire as-of evidence history in deterministic pages of 500, up to a hard limit of 5,000 events.
- Filters every page to the same server-created `created_at` snapshot and orders by `created_at DESC, id DESC`, so rows added during pagination cannot shift the page boundaries.
- Requires an exact count on the first page. Missing counts, query errors or an exceeded history limit cannot produce a partial mastery or review result.
- Returns an explicit `HISTORY_LIMIT_EXCEEDED` response rather than presenting a partial projection when the complete history exceeds the 5,000-event bound.
- Uses deterministic event ordering by assessment timestamp, server-created timestamp and event ID when multiple events share a timestamp.
- Adds stable `snapshot_at` to export pagination; clients should pass the returned value unchanged when requesting the next offset.

**Local verification:** the helper and pagination behavior were exercised in a temporary Node.js 22 harness. The tested cases passed: privacy minimization, idempotency, cross-thread distinctness/deduplication, mastery threshold, streak reset, review intervals, timestamp tie ordering, multi-page reads, frozen snapshot filters, read failures, missing exact counts and fail-closed cap handling. This is not a claim that GitHub Actions or a Supabase deployment test has run.

**Still pending:** run the committed validation script in GitHub Actions; run Deno/Edge Function type checks; generate a proper Supabase CLI migration; validate RLS and server-side writes against an isolated Supabase database; and test authenticated summary/review/export calls end to end. The Supabase development branch gate remains blocked by the current project plan. Production remains untouched.


### R42.1 automated checks completed after this addendum

- Draft PR: [#18 — Ask Einstein R42.1 evidence-led learning intelligence](https://github.com/HamUniversal/Einsteinminds/pull/18).
- GitHub Actions workflow run **#42** completed successfully on 2026-11-30. The three substantive validation steps all completed with success: production release files/JavaScript, R41 tutor runtime/regression, and R42 evidence/mastery/review/pagination checks.
- The Netlify deploy-preview check completed successfully at https://deploy-preview-18--einsteinminds.netlify.app. This is a branch preview, not the production site.
- The PR is still **Draft / Open / Unmerged**. It has not been released to production.
- Current remaining gates: isolated Supabase migration/RLS/Edge Function integration (Pro plan required for the development branch), Deno type checking, authenticated end-to-end learner tests, and manual product/UI regression.



---

## 15. Current privacy, eligibility and consent enforcement — 2026-11-30

A source review confirmed that the existing parent-managed account classification in Supabase `user_metadata` is user-editable. It must never grant consent or eligibility. Parent-managed child Ask conversations and tutor state retain their existing on-device-only privacy boundary.

### 15.1 Server-side eligibility

The shared helper `hasTrustedLearningRecordEligibility(user)` requires:

- `account_type` to be exactly `learner_minimum_age` or `adult_role_minimum_age` in server-controlled `app_metadata`.
- `learning_record_eligibility_verified === true`.
- `learning_record_eligibility_policy_version === "r42-eligibility-v1"`.
- A canonical server timestamp in `learning_record_eligibility_verified_at`.
- A UUID `learning_record_eligibility_reference`.

A parent-managed-child signal in either trusted account metadata or user-editable metadata/age band vetoes eligibility. The independent eligibility-provisioning workflow is not implemented, so no current account should satisfy this path. Do not manually set these values on production accounts.

### 15.2 Append-only consent ledger

Consent itself is not granted by Auth metadata booleans. The newest event in `public.learning_record_consent_events` is authoritative. A grant must match the authenticated account, actor type `self`, fixed purpose `longitudinal_learning_evidence`, supported consent policy version, server-configured notice SHA-256, current eligibility policy and exact eligibility reference. A newer withdrawal disables access.

The SQL proposal keeps the consent ledger behind RLS with no `anon` or `authenticated` grants. The service role receives only SELECT and INSERT; update/delete/truncate privileges are revoked. The evidence table is similarly insert-only for the service role, while authenticated reads remain scoped by `auth.uid() = user_id`. Tutor writes now use INSERT and ignore only duplicate-key conflicts; an update permission is not required.

### 15.3 Consent Edge Function

The new `learning-record-consent` Edge Function:

- Validates the bearer JWT with Supabase Auth and fetches fresh user metadata by authenticated user ID.
- Accepts `status`, `grant`, and `withdraw`; it does not accept a client-supplied owner/actor ID.
- Requires a UUID `Idempotency-Key` for grant and withdrawal operations.
- Allows grant only when trusted eligibility passes, the user explicitly confirms the current policy version, the supplied notice hash matches the server-configured hash, and `LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED=true`.
- Allows the authenticated owner to withdraw even if eligibility has since expired.
- Sets the trusted `learning_record_consent_blocked` deny marker before writing a withdrawal event. If the audit insert fails after the marker succeeds, the account stays blocked and the endpoint reports the audit failure rather than a false success.
- Clears the deny marker only after a new grant event has been inserted. The latest ledger event must still be a valid grant for the feature to become active.

The consent switch must remain unset/false and the notice hash unconfigured until the consent notice, eligibility verification process, and preview acceptance have been approved. The consent endpoint does not itself determine age or guardian authority.

### 15.4 End-to-end authorization path

- The existing `agent` Edge Function checks trusted eligibility and reads the latest consent event using its service-role server client before appending evidence. Any consent lookup error skips the optional evidence write while preserving the tutor response.
- The `learning-record` Edge Function validates the user JWT and eligibility, checks the latest consent event using a separate server-only client, then reads the actual evidence rows through the user's JWT/RLS-scoped database client.
- Missing consent ledger, invalid eligibility, withdrawal, deny marker, or service failure does not produce a mastery/review conclusion.

### 15.5 Verification status

Automated tests cover valid self-consent, missing consent, withdrawal, mismatched owner/actor, obsolete policy, invalid notice hash, wrong eligibility reference, invalid timestamp, child veto, blocked-account override, latest-event ordering, DB query failure, insert-only grants and idempotency.

GitHub Actions now also starts a disposable PostgreSQL 17 service, applies the R42 SQL proposal and validates RLS, explicit role grants, cross-user evidence visibility, client write denial, service-role append-only privileges, server-only consent-sequence access, and latest-consent event ordering. Run #117 passed this database harness alongside both Edge Function Deno type checks, release validation, R41 tutor regressions and the R42 test suite.

The PostgreSQL harness is a real database execution using Supabase-compatible fixture roles and an `auth.uid()` shim. It does **not** validate Supabase Auth JWT issuance/refresh, Supabase Data API settings, real Edge Function secrets, or deployed service-role/API behavior. It does not replace migration execution and authenticated integration testing against an isolated Supabase preview project, nor browser, screen-reader and real-device acceptance.

---

## 16. Current implementation and release checkpoint

- R42 branch includes the evidence writer, reader, shared projection helper, proposed evidence and consent-ledger SQL, and the new consent status/grant/withdraw Edge Function.
- The consent enrollment switch is not configured; the approved notice hash is not configured; trusted eligibility provisioning and the user-facing consent UX are not implemented. All current accounts remain disabled.
- The root Ask frontend sends the active thread ID and preserves the existing compact learning-tools layout. R42 summary/review data is not wired into the UI.
- The Supabase organization is on the Free plan. Only the existing `main` branch is available; no isolated R42 database exists.
- No migration has been applied, no new Edge Function has been deployed, no authenticated database/RLS end-to-end acceptance has been run, and no production systems have been changed.
- The release-validation workflow type-checks both `learning-record` and `learning-record-consent` under Deno 2; runs R41/R42 source regression scripts; and creates a disposable PostgreSQL 17 service to execute the proposed DDL, RLS, grants, user-isolation and append-only checks (run #117 passed). The full pre-existing `agent` type check still reports unrelated legacy diagnostics and is intentionally not broadened in this R42 change.
- PR #18 must remain Draft/Open/Unmerged. No merge or production release is authorized by this blueprint.

**Next gate:** complete approved eligibility and consent UX/policy, provision an isolated Supabase preview environment, generate a proper CLI migration, apply and inspect it only in preview, run security advisors and authenticated RLS/service-role integration tests, then wire the data into the compact Ask workspace and complete manual accessibility/product acceptance.


---

## 17. Server-gated Settings and Ask workspace integration — 2026-11-30

The R42 branch now includes client plumbing for the previously deferred consent and learner-record interface, behind server-authoritative gates.

### 17.1 Consent notice handoff
- `learning-record-consent` status reports `eligibility_verified` and `consent_available`.
- It returns the exact notice text, policy version and notice hash only when the authenticated account passes trusted eligibility, the workflow environment flag is enabled, a bounded notice text is configured, and SHA-256 of that exact text matches the configured hash.
- The grant action independently recomputes the configured text hash and compares the client-supplied hash. A missing or mismatched notice fails closed.
- The client checkbox defaults unchecked and requires an affirmative action. The notice is inserted with textContent, not interpreted as HTML.
- Withdrawal remains available for a previously granted account even when the enrollment notice/configuration is no longer available.

### 17.2 Ask integration
- Ask checks the consent status on entry; only an active server-confirmed consent loads the R42 summary.
- The existing compact Learning progress panel receives a separate, clearly labeled cross-session evidence block. Existing per-thread mastery remains intact and is not overwritten.
- Detailed review items are fetched only when the learner opens the mastery panel.
- A due review offers a learner-initiated fresh question; it does not start automatically.
- After a successful interactive-tutor turn, the summary refreshes without an additional AI/provider call.
- Record-service failure does not replace, remove or invalidate a successful tutor response.
- Supervised/parent-managed sessions are excluded from R42 UI requests, in addition to the server-side eligibility veto.

### 17.3 Visibility and current operating state
The Settings section is not rendered unless the backend explicitly returns a valid consent notice handoff or a previously granted decision that can be withdrawn. If the Edge Function/table is unavailable, eligibility is unverified, the workflow flag is off, the notice text/hash pair is absent or mismatched, or the account is supervised, the enrollment UI remains hidden. Ask remains usable independently.

The local Supabase CI test uses an explicitly synthetic notice fixture to validate notice delivery and hash enforcement. It is not approved product copy and is not present in any hosted secret. Production eligibility, notice, hash and enrollment configuration remain unset. No R42 table or Edge Function is deployed to the hosted project.

**Still pending:** hosted isolated Supabase environment, approved production eligibility and notice processes, hosted project integration, retention/deletion controls, child/guardian pathway, manual responsive/accessibility testing, and separate release approval.
