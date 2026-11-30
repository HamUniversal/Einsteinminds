# Ask Einstein R42.0 — Source, Deployment & Data Reconciliation

**Date:** 2026-11-30  
**Scope:** Read-only source and database inventory  
**Repository:** `HamUniversal/Einsteinminds`  
**Development branch:** `feature/ask-einstein-r42-learning-intelligence`  
**Supabase project:** `fxxjainrhtdezyzbqynn`

## Executive result

R42.0 resolves the tutor deployment-version discrepancy and confirms source parity. Production `agent` is version 62; `agent-tutor-preview` is version 50. Both are active, JWT verification is enabled, and both run exactly the same source as GitHub `main` and the R42 branch's inherited R41 source.

The database inventory also finds existing learner state inside `public.user_workspaces.state`, including a tutor object with pathway, diagnostic, misconception and mastery-ledger fields. Therefore, R42 must not create duplicate learner-state structures before the existing frontend persistence contract is understood.

The main remaining blocker is the full live dashboard frontend source: GitHub's file-content interface returns an empty body for the large root `index.html`, even though its blob exists. The exact deployed Hostinger file and referenced assets still need to be exported and inspected before UI implementation.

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

Read-only inventory of the public schema found no dedicated R42 tables named or serving as:
- learner goals,
- shared learning concepts,
- append-only learning evidence events,
- derived learning mastery snapshots,
- review queue records.

The existing `public.user_workspaces` table stores a JSONB workspace snapshot. Its current record includes these relevant top-level keys:
- `askThreads`
- `tutor`
- `mastery`

The `tutor` object includes:
- `learningPath`
- `diagnostic`
- `misconceptions`
- `masteryLedger`
- `masterySeen`
- the existing subject, learner level, goal, concept, evidence and progress fields.

Metadata-only inspection of the current workspace found:
- `tutor.masteryLedger`: array, currently empty.
- `tutor.masterySeen`: array, currently empty.
- `askThreads`: array with 14 entries.
- The separate top-level `mastery` object has reward/progress-style keys `amount`, `awardedAt`, `mb`, `mm`, `ws`; it is not the tutor's concept-evidence ledger.

No message bodies, learner answers, document contents or other private workspace values were read for this inventory.

### Existing access controls

`user_workspaces` has RLS enabled. Its authenticated policies scope SELECT, INSERT, UPDATE and DELETE to `auth.uid() = user_id`. The UPDATE policy includes both `USING` and `WITH CHECK`.

The existing `consume_ask_quota` function is not marked SECURITY DEFINER. Existing workspace and quota controls must remain intact.

## 5. Architecture decisions for R42

1. Preserve the deployed R41 `agent` function and its request/response contract.
2. Treat `user_workspaces.state.tutor` as an existing learner-state contract that must be mapped, not discarded or duplicated.
3. Keep the separate top-level reward `mastery` object distinct from concept-level tutor evidence.
4. Do not backfill old chat messages or AI-generated explanations as independent evidence.
5. Do not create R42 tables until the complete frontend persistence flow, event semantics, data ownership and retention needs are reviewed.
6. A normalized append-only event table remains a candidate if the existing JSONB ledger cannot meet R42's auditability, concurrency, query, retention or integrity needs. If chosen, it must be additive, owner-scoped, idempotent and preview-only until release approval.
7. Do not add a new Edge Function or alter the database merely to match a proposed architecture diagram.

## 6. Frontend source blocker

GitHub identifies the root `index.html` blob as `e766a8abeaa1a1e5d376aba700050f9d3bd39609`, but the file-content interface returned zero characters for the 1.59 MB file, including bounded line-range retrieval attempts.

This does not mean the file is empty. It means the source has not yet been reviewed through a reliable retrieval path.

Before frontend changes:
- Export the exact live Hostinger `public_html/index.html`.
- Export every referenced local JavaScript, CSS, font, image and manifest asset needed to reproduce the page.
- Record file sizes and hashes.
- Compare the export with GitHub's root blob and the actual live site.
- Identify the exact Ask Einstein route, its persistence functions, UI component boundaries and responsive behavior.
- Keep `classic/index.html` separate; it is not a substitute for the newer root dashboard.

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
