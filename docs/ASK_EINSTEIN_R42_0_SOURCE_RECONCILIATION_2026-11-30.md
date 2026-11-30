# Ask Einstein R42.0 — Source, Deployment & Data Reconciliation

**Date:** 2026-11-30  
**Scope:** Read-only source and database inventory  
**Repository:** `HamUniversal/Einsteinminds`  
**Development branch:** `feature/ask-einstein-r42-learning-intelligence`  
**Supabase project:** `fxxjainrhtdezyzbqynn`

## Executive result

R42.0 resolves the tutor deployment-version discrepancy and confirms source parity. Production `agent` is version 62; `agent-tutor-preview` is version 50. Both are active, JWT verification is enabled, and both run exactly the same source as GitHub `main` and the R42 branch's inherited R41 source.

The database inventory also finds existing learner state inside `public.user_workspaces.state`, including a tutor object with pathway, diagnostic, misconception and mastery-ledger fields. Therefore, R42 must not create duplicate learner-state structures before the existing frontend persistence contract is understood.

The full GitHub dashboard frontend source has now been recovered through the blob endpoint and the live public site shows the same Ask Einstein panel structure. Isolated R42 frontend development can proceed from GitHub `main`; exact Hostinger file/hash parity remains a pre-deployment gate.

## 1. Live Supabase deployment

Read-only project metadata:

| Item | Observed state |
|---|---|
| Project | `Einsteinminds` |
| Project ref | `fxxjainrhtdezyzbqynn` |
| Region | `us-west-2` |
| Project status | `ACTIVE_HEALTHY` |
| PostgreSQL | 17.11 |

Active tutor functions:

| Function | Version | Status | JWT verification | Deployed source fingerprint |
|---|---:|---|---|---|
| `agent` | 62 | ACTIVE | true | `5f9bb5e79751acc2d518b0a6462634a78d2a3e84e548372cac52e4429366af45` |
| `agent-tutor-preview` | 50 | ACTIVE | true | `5f9bb5e79751acc2d518b0a6462634a78d2a3e84e548372cac52e4429366af45` |
| `agent-rollback-v45` | 8 | ACTIVE | true | `dff6f036496bdde1390669a246270cdad9e4ff73a623c077eb342d1ae18aa2f0` |

The deployed `agent` and `agent-tutor-preview` source files were both retrieved. Each is 302,305 characters, and their contents are identical.

## 2. GitHub-to-production source parity

The current GitHub `main` file and the R42 branch's inherited `supabase/functions/agent/index.ts` both have Git blob SHA:

`590dfeaf239428caaa37b73c995df446f6b7eaf0`

Their complete 302,305-character contents match the retrieved deployed `agent` and preview source exactly.

The source contains the R41 universal learning-design and self-regulation runtime. It does not contain R42 implementation code.

This resolves the historical version discrepancy:
- The November 28 release document's v46 is a historical snapshot.
- The November 29 R40.1.2 note's v60 is also a historical snapshot.
- Current live metadata is v62 production and v50 preview.
- The source fingerprint, rather than the version counter alone, is the reliable parity check.

## 3. Current tutor request and state contract

The deployed function retains:
- Modes: `general`, `research`, `explain`, `create`, `analyze`, `code`, `translate`, `math`, `write`, `teach`, `debate`, `summarize`.
- Intents: `hint`, `alternate`, `example`, `check`, `breakdown`, `full`.
- Explicit teach flags: `path_request`, `diagnostic_request`, `repair_request`.
- Existing 14-field `EM_STATE` contract: `subjectArea`, `learnerLevel`, `lessonGoal`, `currentConcept`, `assessedConcept`, `independentCheck`, `learningPath`, `diagnostic`, `misconceptions`, `understanding`, `lastCheck`, `misconception`, `nextStep`, `evidence`.
- Bounded `mastery_context` input and normalized `learning_state` output.
- Authenticated user validation, JWT verification, entitlement checks, free-use quota enforcement, existing provider routing, resource-directory integration and bounded document text context.

The `agent` function generates and normalizes tutor learning state. It does not currently append evidence to a dedicated learning-evidence table.

## 4. Current database and workspace state

Read-only inventory of the public schema found no dedicated R42 tables serving as learner goals, shared learning concepts, append-only learning evidence events, derived mastery snapshots or review queue records.

The existing `public.user_workspaces` JSONB snapshot contains the Ask Einstein thread collection:
- 14 conversation threads.
- 50 total messages.
- A tutor-state object on all 14 threads.
- One thread currently has one mastery-ledger item.
- No persisted thread currently has a learning-pathway or diagnostic object.

No message bodies, learner answers, document contents or other private workspace values were read for this inventory.

### Existing per-thread mastery system

The root GitHub frontend already implements:
- A per-thread `masteryLedger` and `masterySeen` list.
- Up to 24 concepts per thread and up to 12 question-history records per concept.
- Outcome counts, independent-correct counts, streaks and review-due timestamps.
- A secure status only after at least two consecutive independent correct checks.
- Review scheduling currently coded as 4 hours after an incorrect response, 18 hours after a partial response, then 24/72/168/336 hours as independent correct streaks increase. These are existing application parameters, not universal or scientifically validated intervals.
- A compact `mastery_context` sent to the agent containing at most four due or needs-practice concept summaries.
- A concept is marked `secure` only when its streak and independent-correct count both reach at least two; a correct response counts as independent only when the backend state explicitly sets `independentCheck === true`.
- The existing scheduler uses 4 hours after an incorrect response, 18 hours after a partial response, then 24, 72, 168 and 336 hours as consecutive independent-correct streaks increase. These are existing product settings, not scientifically optimal intervals.
- Each concept's question history is capped at 12 entries; each thread's concept ledger is capped at 24 entries. The existing question fingerprint is based on subject, concept and the prior assistant question text. R42 should add a meaningful context fingerprint to avoid conflating repeated generic wording with distinct changed-context checks.
- The current per-thread ledger is not a global learner record. The cross-thread R42 summary should aggregate existing thread ledgers and new evidence events without counting the same assessment fingerprint twice.

The separate top-level `mastery` object contains reward/progress-style fields (`amount`, `awardedAt`, `mb`, `mm`, `ws`). It is not the tutor's concept-evidence ledger.

### Existing cloud persistence and privacy boundary

The frontend's cloud workspace payload preserves `askThreads` and clears duplicate top-level `chat` and `tutor` fields. Each conversation's transcript and tutor state therefore travel inside its thread record. The frontend calls the authenticated `platform-api` actions `summary` and `workspace_save`; the server derives the workspace owner from the authenticated user before reading or upserting `user_workspaces`.

Parent-managed child sessions intentionally synchronize only non-personal preferences and selected domain settings, not Ask transcripts or tutor records. R42 must preserve this privacy boundary unless a separately reviewed guardian-consent and data-governance design explicitly changes it.

### Existing access controls

`user_workspaces` has RLS enabled. Its authenticated policies scope SELECT, INSERT, UPDATE and DELETE to `auth.uid() = user_id`. The UPDATE policy includes both `USING` and `WITH CHECK`.

The existing `consume_ask_quota` function is not marked SECURITY DEFINER. Existing workspace, authentication and quota controls must remain intact.

## 5. Architecture decisions for R42

1. Preserve the deployed R41 `agent` function and its request/response contract.
2. Treat `user_workspaces.state.tutor` as an existing learner-state contract that must be mapped, not discarded or duplicated.
3. Keep the separate top-level reward `mastery` object distinct from concept-level tutor evidence.
4. Do not backfill old chat messages or AI-generated explanations as independent evidence.
5. Do not create R42 tables until the complete frontend persistence flow, event semantics, data ownership and retention needs are reviewed.
6. A normalized append-only event table remains a candidate if the existing JSONB ledger cannot meet R42's auditability, concurrency, query, retention or integrity needs. If chosen, it must be additive, owner-scoped, idempotent and preview-only until release approval.
7. Do not add a new Edge Function or alter the database merely to match a proposed architecture diagram.

## 6. Frontend source and live-page reconciliation

The full GitHub root `index.html` was successfully retrieved using its blob SHA:
- Blob SHA: `e766a8abeaa1a1e5d376aba700050f9d3bd39609`
- 1,445,145 characters and 13,579 lines.

The source includes the current Ask Einstein route, conversation controls, Einstein Tutor status, Learning tools, Learning progress, Learning insights, Learning pathway and Diagnostic & readiness panels. It also contains the per-thread mastery ledger, review scheduling, thread switching and cloud workspace persistence code.

A fresh read-only inspection of `https://einsteinminds.com/` showed the same Ask Einstein conversation controls and learning panels. This supports that the live page is serving the same product structure, but it does not prove that the exact Hostinger file bytes and all referenced assets match the GitHub blob.

Before production deployment:
- Export the exact live Hostinger `public_html/index.html` and referenced assets.
- Record file sizes and hashes, and compare them with the GitHub source.
- Keep `classic/index.html` separate; it is not a substitute for the newer root dashboard.
- Preserve all current Ask Einstein interactions, thread persistence, export/import behavior, authentication and child-account privacy boundaries.

Isolated R42 development on the GitHub branch may proceed from the retrieved root source. Exact Hostinger file/hash parity remains a release gate, not a reason to patch production speculatively.

## 7. R42.1 entry criteria

R42.1 may begin when the full deployed frontend source and referenced assets are available for review. Then:
- map the frontend tutor object and mastery ledger to the live Supabase workspace contract;
- trace save/load, lesson resume, chat-thread switching, backup import/export and account isolation;
- decide whether to reuse the JSONB workspace ledger, add a normalized event store, or use a hybrid with a clearly defined source of truth;
- document an additive migration and rollback plan before any schema write;
- build deterministic fixtures for independence, duplicate events, changed contexts, review eligibility and delayed retention.

## 8. Change log and non-actions

This reconciliation was read-only with respect to production.

- No Edge Function was deployed or changed.
- No database table, migration, policy, RPC, or row was changed.
- No secrets, Auth settings, quota rules, billing or PayPal settings were changed.
- No Hostinger file, DNS, SSL, CDN or deployment setting was changed.
- No pull request was opened and no deployment was triggered.
- No TinyFish session was used.

**R42.0 result:** production tutor source parity is confirmed; existing workspace/tutor persistence has been identified; full frontend source export remains the prerequisite for safe R42.1 implementation.
