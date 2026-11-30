# Ask Einstein R42.1 — GitHub Preview Validation Report

**Date:** 2026-11-30  
**Repository:** `HamUniversal/Einsteinminds`  
**Branch:** `feature/ask-einstein-r42-learning-intelligence`  
**Current code/test checkpoint:** `70d918130953dafed7ec41b7aa52d2926ba19291`  
**Pull request:** [#18 — Draft R42.1 evidence-led learning intelligence](https://github.com/HamUniversal/Einsteinminds/pull/18)  
**Release status:** Draft only; not merged; not approved for production

## 1. Work completed in this validation pass

### Complete-history learner projections

The learner-record endpoint previously projected mastery and review status from one page of up to 500 events. That could undercount evidence and produce an incomplete cross-thread learning picture for accounts with larger histories.

R42.1 now uses a shared `fetchProjectionHistory` reader that:

- Reads in pages of 500 records.
- Uses an exact row count on the initial query.
- Filters all pages to a fixed server-created `created_at` snapshot.
- Orders pages by `created_at DESC, id DESC` so inserts made after the snapshot do not shift pagination boundaries.
- Loads at most 5,000 events for a projection.
- Returns no partial mastery or review conclusion when the full history cannot be proven complete.
- Fails closed on query errors or unavailable exact counts.

A history above the 5,000-event bound returns `HISTORY_LIMIT_EXCEEDED` with the total count and snapshot timestamp. It does not return a misleading partial mastery result.

### Deterministic mastery ordering

Events are ordered by:
1. Assessment time (`occurred_at`).
2. Server-created time (`created_at`) when assessment timestamps tie.
3. Event ID as the final stable tie-breaker.

This makes the projected latest result and current independent streak independent of the database's incidental row order.

### Export consistency and performance

- Export pages now return a `snapshot_at` value. Subsequent export requests can pass that exact value with the next offset to keep the export set stable while new events are added.
- The SQL proposal now includes an index on `(user_id, created_at DESC, id DESC)` to support the history pagination and ordering query.
- Existing user/time and user/subject/concept/time indexes remain in place.

## 2. Validation results

**Automated checks passed.**

- **GitHub Actions run #45:** success on the code/test checkpoint above. All substantive workflow steps passed: release-file and JavaScript validation, the existing R41 tutor regression checks, and the R42 evidence/mastery/review/pagination/index validation script.
- **Source-level integration review:** 19 of 19 checks passed against the branch's current GitHub files. Checks cover active thread identity, server-only evidence writes, idempotent upsert, JWT verification, per-user ownership filters, fail-closed history behavior, export snapshots, RLS and client write restrictions.
- **Local Node.js 22 harness:** core evidence construction, privacy minimization, idempotency, cross-thread deduplication, mastery threshold, streak reset, review intervals, timestamp tie handling, multi-page loading, snapshot filtering, missing counts, page failures and history-cap behavior passed.
- **Netlify deploy preview:** succeeded for PR #18 at https://deploy-preview-18--einsteinminds.netlify.app.

The CI run is the authoritative execution of the committed `scripts/validate-learning-record.mjs` file. The local harness was an additional exercise of the shared helper and pagination scenarios, not a substitute for CI.

## 3. Current repository state

The R42 branch remains isolated from `main`. The PR is still Draft/Open/Unmerged. No merge or production release occurred.

Files touched by the branch remain limited to:
- `.github/workflows/validate-release.yml`
- `docs/ASK_EINSTEIN_R42_0_SOURCE_RECONCILIATION_2026-11-30.md`
- `docs/ASK_EINSTEIN_R42_MASTER_SPEC_2026-11-30.md`
- `docs/ASK_EINSTEIN_R42_TECHNICAL_BLUEPRINT_2026-11-30.md`
- `docs/ASK_EINSTEIN_R42_1_GITHUB_VALIDATION_2026-11-30.md`
- `index.html` (one additive active-thread ID field in the tutor request)
- `scripts/validate-learning-record.mjs`
- `supabase/functions/_shared/learning-evidence.js`
- `supabase/functions/agent/index.ts`
- `supabase/functions/learning-record/index.ts`
- `supabase/r42/learning_evidence_events.sql`

## 4. Remaining gates and hard boundaries

| Item | Status |
|---|---|
| GitHub Actions release/R41/R42 validation | Passed |
| Source-level integration review | Passed, 19/19 |
| Netlify branch preview build/deploy status | Passed |
| Deno / Edge Function type check | Pending; Deno is not installed in the available runner |
| Supabase CLI migration generation | Pending; Supabase CLI is not installed |
| Isolated Supabase development branch | Blocked by current plan; Supabase requires Pro or above |
| SQL execution, RLS verification, service-role write integration | Not run |
| Authenticated end-to-end learner-record tests | Not run |
| Ask Einstein UI integration and manual desktop/mobile regression | Not started |
| Production deployment | Not authorized or attempted |

The user approved the previously disclosed Supabase branch rate of **US$0.01344/hour**, but Supabase rejected branch creation with the plan restriction: development branching is available only on Pro or above. The branch list was checked afterward; no preview branch was created and no branch compute charge was started.

No SQL was applied to any database. No Edge Function was deployed. No production Supabase, Hostinger, PayPal, billing, Auth, quota, DNS, SSL or CDN settings were changed.

## 5. Recommended next session

1. Keep PR #18 Draft and unmerged.
2. When an isolated Supabase preview database is available, create a proper CLI migration, apply the schema only to that branch, run Supabase security/performance advisors, and validate RLS and service-role writes.
3. Run Deno type checks and authenticated integration tests for summary, review queue and export pagination.
4. Only after those gates pass, continue R42-009 compact Ask workspace integration and full responsive UI regression.
5. Require a separate review and release approval before any production deployment.

**Checkpoint conclusion:** R42.1's GitHub-side code and automated regression validation are in good shape. It is not a production-ready release until isolated database and authenticated integration validation are completed.


---

## 6. Security hardening follow-up — 2026-11-30

A follow-up review found that the product's supervised-child account classification is currently read from Supabase `user_metadata`, which is user-editable. That classification is suitable for frontend behavior but not sufficient as a server-side authorization grant.

R42.1 now adds a fail-closed helper, `hasTrustedLearningRecordConsent(user)`, which permits learner-record writes and reads only when authenticated server-returned Supabase `app_metadata` contains all of the following:
- `account_type` is `learner_minimum_age` or `adult_role_minimum_age`;
- `learning_record_enabled === true`;
- `learning_record_consent === true`.

Any `parent_managed_child` signal in app metadata or user metadata, or `age_band === "parent_managed"`, vetoes the permission. User-editable metadata can never enable the feature. The agent continues returning a valid tutor answer even when evidence storage is disabled; only the optional event write is skipped. The reader returns `403 LEARNING_RECORD_NOT_ENABLED` before any table query.

**This is intentionally off by default for every current account.** The current account provisioning flow does not populate the new trusted app-metadata claims. A separate approved server-side consent/eligibility process must be designed before any adult/learner account is enabled. Do not manually enable production users or enable parent-managed child records as part of this branch.

The reader's Authorization header parsing was also corrected to match ordinary Bearer tokens. A committed regression assertion protects the correct whitespace handling.

### CI type-check addition

The GitHub Actions workflow now installs Deno 2 using the official `denoland/setup-deno@v2` action and runs a source-only `deno check --no-config` for both `agent` and `learning-record`. The first CI run after this addition must pass before these files are considered type-checked. This step performs no deployment and no database writes.

## 7. Current checkpoint after security hardening

The latest branch head includes the consent gate, Bearer-token parsing correction, consent-policy test fixtures, and Deno CI type-check step. The earlier Actions runs (#42–#47) passed before these latest changes; they do **not** validate this follow-up. The next GitHub Actions run is authoritative for the updated code. Supabase preview integration remains blocked by the current project plan, and no SQL or Edge Function has been deployed.
