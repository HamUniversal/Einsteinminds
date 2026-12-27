# Ask Einstein R42.1 — Controlled Release Runbook

**Prepared:** 2026-11-30  
**Free-tier execution update:** 2026-11-30  
**Disposition:** PREPARED — **NO-GO / NOT AUTHORIZED FOR PRODUCTION**  
**Pull request:** [#18 — Draft, open, unmerged](https://github.com/HamUniversal/Einsteinminds/pull/18)  
**Branch:** `feature/ask-einstein-r42-learning-intelligence`  
**Preparation baseline before Free-tier update:** `df55428fbe28893618794bc63c9527a78ea41488`  
**Latest completed validation before this update:** GitHub Actions run [#131](https://github.com/HamUniversal/Einsteinminds/actions/runs/46381027681), all 21 job steps successful; Netlify deploy-preview status successful.

This document prepares a controlled release process. It is not an approval, deployment instruction, production change request, or waiver of any gate below. The PR must remain Draft and unmerged until the hard gates are independently evidenced and a separate production authorization is recorded.

---

## 1. Release scope and safety invariants

R42.1 adds cross-thread learning evidence, consent provenance, a learner-controlled Settings enrollment experience, and an Ask learning summary/review integration. The release must preserve the existing Ask Tutor, interactive lessons, per-thread learning state, workspace, imports/exports, diagnostics and all unrelated platform features.

The release must preserve these invariants:

1. **Opt-in only.** No learner is enrolled by default. The checkbox is unchecked, the exact approved notice is shown before consent, and declining does not impair ordinary tutoring.
2. **Server-authoritative eligibility.** Identity and eligibility are derived from authenticated server-side state. Never authorize from client input or user-editable `user_metadata`.
3. **Child privacy.** Parent-managed/supervised child records remain excluded. No child record collection until a separate guardian-authority, notice, access, retention, withdrawal and deletion pathway is reviewed and validated.
4. **Fail closed.** Missing services, unverified eligibility, missing/mismatched notice hash, unavailable consent, withdrawal or unexpected state must keep R42 reads/writes and enrollment unavailable without breaking ordinary tutoring.
5. **No raw chat archive.** Store only the minimum approved evidence; do not convert historical conversation transcripts into mastery evidence.
6. **Append-only audit history.** Rollback disables new activity; it must not delete evidence or consent history as a rollback shortcut.
7. **No surprise dependencies or cost.** Do not upgrade a plan, provision paid infrastructure, add a provider, or alter unrelated projects without separate authorization.
8. **No collateral production changes.** PayPal, billing, quotas, Auth, DNS, SSL, CDN, unrelated Supabase functions/projects and existing Hostinger site behavior are out of scope.

## 2. Verified release-candidate snapshot

The following facts were checked during release preparation on 2026-11-30:

| Item | Verified state |
|---|---|
| PR #18 | Open, Draft, unmerged; no submitted review approvals or inline review threads were returned |
| PR base | `main` at `332b42cebb46c7d1849173a723c839ac039856e6` |
| Preparation branch head | `b992e61938dac7eacb010888865b57e5be43c1a5` |
| Branch comparison | 122 commits ahead of `main`, 0 behind at the snapshot |
| GitHub Actions run #129 | All 21 steps passed on the source-bearing implementation checkpoint |
| GitHub Actions run #130 | All 21 steps passed on the documentation-synchronized head `b992e61938dac7eacb010888865b57e5be43c1a5` |
| Netlify deploy preview | Commit status successful at the preparation snapshot: https://deploy-preview-18--einsteinminds.netlify.app |
| Production Supabase | Project `fxxjainrhtdezyzbqynn`, `ACTIVE_HEALTHY`, PostgreSQL 17.11 |
| Supabase organization | Free plan |
| Supabase branches | Only the existing `main` branch; no R42 development branch |
| Hosted R42 schema/functions | No R42 evidence/consent migration, `learning-record` function or `learning-record-consent` function deployed |
| Existing production Tutor functions | `agent` ACTIVE v62; `agent-tutor-preview` ACTIVE v50; `agent-rollback-v45` ACTIVE v8 |
| Production consent configuration | No approved production notice/hash or enrollment enablement configured |
| Production learner-record access | OFF |

The GitHub Actions Supabase stack is ephemeral local CI infrastructure. It is **not** a hosted Supabase preview project and does not validate project-specific remote secrets, settings, Data API behavior, deployed service-role access or production configuration.

The Netlify preview is a branch preview, not Hostinger production and not an acceptance test of the database-backed workflow. The exact live Hostinger `public_html/index.html` and referenced assets still require hash comparison.

## 3. Hard release gates — all required

A single unresolved hard gate means **NO-GO**.

| Gate | Required evidence | Current disposition |
|---|---|---|
| Independent source/security review | Complete diff reviewed; concerns resolved; required approvals recorded | **OPEN** — no PR approvals recorded |
| Hosted isolated Supabase environment | Separate project or development branch; no testing against production; environment and cost approved | **BLOCKED** — organization is Free and only `main` exists |
| Migration and database acceptance | CLI-generated migration; preview-only application; schema, grants, RLS, append-only permissions, cross-user denial and Supabase advisors reviewed | **PENDING** — disposable local CI only |
| Real Supabase authentication | Separate test accounts; real JWT/session behavior; authenticated function calls; service-role and Data API settings verified on isolated preview | **PENDING** |
| Trusted eligibility | Reviewed server-side eligibility and account-provisioning process; user-editable metadata cannot grant eligibility | **NOT READY** |
| Consent notice and policy | Applicable privacy/product review; final purpose, exact text, version, withdrawal and support details approved; exact SHA-256 independently checked | **NOT APPROVED** — CI fixture is synthetic and must never be reused |
| Guardian/child pathway | Separate verified guardian authority, child-specific consent, access separation, withdrawal, retention and deletion design | **NOT IMPLEMENTED** — supervised child records remain excluded |
| Retention and deletion | Approved schedule and working user-scoped deletion lifecycle for source evidence, projections, review state, caches, exports and backup/retention exceptions | **NOT READY** — export exists; deletion is deferred |
| User-experience acceptance | Manual desktop/mobile and real-device testing; keyboard-only and screen-reader review; focus/errors/empty/offline/withdrawal states; localization review | **NOT RUN** |
| Production source parity | Exact Hostinger live HTML and asset hashes compared to the approved release artifact | **NOT VERIFIED** |
| Backup and rollback rehearsal | Timestamped Hostinger and Supabase backups; verified restore; exact pre-release frontend and function sources/hashes preserved; rollback rehearsal passed | **NOT RUN** |
| Final authorization | Dated release review, declared rollout scope, named approver and explicit production authorization | **NOT GRANTED** |

### Supabase plan/cost boundary

The previous hourly branch estimate does not override the organization's Free-plan restriction. Do not upgrade the organization, create a paid project, start paid compute, or repurpose another product's Supabase project to bypass the blocker. A separate plan/expense decision is required before hosted preview provisioning. Do not change production merely because a preview environment is unavailable.

### Consent configuration boundary

The CI-only test notice is explicitly synthetic and not an approved notice. Never copy it into hosted configuration. The production values `LEARNING_RECORD_CONSENT_NOTICE_TEXT`, `LEARNING_RECORD_CONSENT_NOTICE_SHA256` and `LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED` must remain unset/false until the real notice, eligibility process, preview tests and release review all pass. Compute the hash from the final exact UTF-8 text, independently recompute it, and verify the function rejects any mismatch. Do not set user eligibility manually to make the UI appear.

## 4. Controlled release sequence

### Phase A — Freeze and review the candidate

1. Keep PR #18 Draft. Record the exact head SHA, base SHA, workflow run URLs and preview status.
2. Review the complete 18-file candidate diff at the final head, including the large root `index.html`, the existing `agent` modification, both new functions, shared helper, SQL proposal, tests and workflow.
3. Confirm no secrets, tokens, test identities, synthetic consent notice or environment credentials are committed.
4. Obtain independent code/security review and resolve every blocking comment.
5. Re-run required checks on the exact final head. A successful earlier SHA is not evidence for later code changes.
6. Mark ready for review only after the hard gates are satisfied. Merge only after the required review and a separate explicit release authorization.

### Phase B — Establish isolated hosted Supabase preview

1. Provision a dedicated R42 preview project or branch only after plan, cost and environment ownership are approved.
2. Record project ref, region, PostgreSQL version, branch parent, API/Data API settings and secret names. Do not copy production service-role credentials into a browser or test artifact.
3. Generate the migration using the current documented Supabase CLI workflow; apply it only to the isolated preview.
4. Run Supabase security/performance advisors. Inspect grants, policies, constraints, indexes, Data API exposure and append-only privileges.
5. Test with separate synthetic accounts: eligible learner, ineligible learner, supervised/parent-managed account and unrelated account.
6. Validate authenticated JWT behavior, session expiry/revocation expectations, trusted eligibility, notice/hash mismatch, idempotency, grant, withdrawal, re-grant, export, review, owner isolation and client write-denial.
7. Verify that withdrawal disables future reads/writes as designed and that deletion behavior matches the approved policy.
8. Record schema/migration hash, deployed function source hashes and test evidence.

### Phase C — Finish governance and product acceptance

1. Obtain the appropriate privacy/legal/product review for the actual markets and account types. This runbook is not legal advice or a legal determination.
2. Approve exact consent text and policy version. Explain purpose, data categories, retention, withdrawal, export/deletion, support and any limitations in plain language.
3. Implement trusted eligibility provisioning. Client flags and user-editable metadata must never grant permission.
4. Keep supervised children excluded until a separate guardian pathway is complete.
5. Complete deletion and retention implementation before collecting durable records from real learners.
6. Test the complete Settings opt-in/withdraw sequence and Ask summary/review flow with real authenticated preview accounts.
7. Complete desktop, mobile, keyboard, screen-reader, localization and regression acceptance. Confirm existing Ask tutoring, lesson progress, diagnostics, workspace, import/export and support paths remain intact.
8. Record any known limitation and obtain product-owner acceptance. Do not silently expand scope.

### Phase D — Production change window

Only after every hard gate is signed off and a separate production release authorization is recorded:

1. Freeze one immutable release SHA and artifact manifest. No unreviewed edits during the window.
2. Capture a fresh Supabase backup and Hostinger file/asset backup. Verify that backups can be restored. Capture the exact currently deployed `agent` source/version/hash and current frontend/assets; do not assume a function named `agent-rollback-v45` is a complete rollback without verifying its contents and behavior.
3. Record the maintenance/change window, owner, monitoring contacts and stop authority.
4. Apply only the approved additive database migration. Verify migration result, schema, RLS, grants and advisors immediately.
5. Deploy the exact preview-tested Edge Function source with JWT verification enabled where required. Verify function version and source hash. Configure no production enrollment until the approved policy/notice configuration is independently verified.
6. Deploy the exact reviewed frontend artifact and assets to Hostinger only after exact production parity and backup checks. Do not overwrite unrelated paths or remove existing assets.
7. With enrollment still disabled, smoke-test sign-in, ordinary Ask responses, interactive lessons, saved progress, diagnostics, pathways, review, import/export and all existing critical routes. Confirm ordinary tutoring continues if R42 services are unavailable.
8. Verify the real notice/hash handoff and trusted eligibility with designated synthetic/internal test accounts. Confirm the checkbox is initially unchecked and no enrollment occurs without an explicit learner action.
9. Only after an additional go/no-go check, provision the approved notice/hash and enable the server-side workflow for the approved scope. Eligibility must be granted through the reviewed trusted process, not manual metadata edits.
10. Begin with a small, explicitly allowlisted test cohort of verified eligible accounts. Expand only after observed stability and consent/data-integrity checks. Do not silently enroll existing users.
11. Monitor function errors, authentication/authorization denials, consent/hash mismatches, duplicate/idempotency behavior, evidence write/read integrity, cross-account access, Ask latency and ordinary Tutor error rates.
12. Keep the previous frontend artifact and exact prior function source available for immediate rollback.

## 5. Immediate stop conditions

Stop rollout and begin rollback assessment immediately if any of these occurs:

- Any cross-account read/write, owner mismatch, unauthorized consent or unexpected learner record.
- Any supervised/parent-managed child is exposed to R42 enrollment or evidence collection.
- Consent text/hash mismatch, missing notice, preselected consent, or enrollment without a deliberate affirmative action.
- Direct client write access to append-only evidence or consent ledgers.
- Unexpected data loss, migration damage, broken sign-in, Ask Tutor regression or loss of existing lesson/workspace data.
- Sustained function errors, severe latency, repeated auth failures, or any unexplained behavior that could affect learning records or ordinary tutoring.
- A release artifact hash differs from the approved manifest or the verified backup/rollback point is unavailable.

Do not continue the rollout to meet a schedule. Preserve logs and evidence, disable enrollment, and investigate before any retry.

## 6. Rollback procedure

1. **Disable new enrollment first:** set the server-side workflow switch to false and verify that new consent availability is no longer returned.
2. **Stop new R42 writes:** disable the R42 UI/service path or deploy the exact pre-R42 Tutor function source as appropriate. Verify ordinary Ask tutoring remains available.
3. **Restore frontend:** redeploy the verified pre-release Hostinger frontend and matching assets from the backup manifest.
4. **Restore function behavior:** restore the captured pre-release `agent` source/version/hash if the modified Tutor function is implicated. Do not assume an older named function is equivalent until independently proven.
5. **Do not drop R42 tables or delete append-only evidence/consent history as a rollback action.** Disable access/writes and preserve the records for governed retention, investigation or an approved deletion request.
6. Verify sign-in, Ask Tutor, interactive lessons, progress persistence, import/export and unrelated platform features.
7. Record the trigger, actions, deployed hashes, affected scope, data integrity findings and owner approval before a future retry.

Any data deletion must follow the approved retention/deletion process, not an emergency deployment rollback.

## 7. Release decision record

Complete this record only after the evidence exists:

| Decision item | Required record |
|---|---|
| Final candidate SHA | Exact immutable SHA |
| Independent code/security review | Reviewer, date, disposition, unresolved comments |
| Hosted preview | Project/branch ref, cost approval, migration and function hashes |
| Database/Auth acceptance | Test report, advisors, RLS, JWT and service-role evidence |
| Eligibility and consent | Approved process, approved notice/policy version and independently verified SHA-256 |
| Child/guardian scope | Explicitly excluded, or separate approved pathway evidence |
| Retention/deletion | Policy version and passing test evidence |
| Manual product/accessibility acceptance | Testers, devices, locales, results and defects |
| Hostinger parity/backup | Production hash manifest, backup location, restore evidence |
| Rollback rehearsal | Steps, restored artifact/function hashes, result |
| Rollout scope and monitoring | Allowlist, owner, monitoring and stop authority |
| Final decision | GO / NO-GO, approver, exact date/time |

**Current decision: NO-GO.** The source and CI stages are validated, but the hosted preview, trusted real-account eligibility, approved notice, retention/deletion, manual acceptance, production parity, backup/rollback rehearsal and final production authorization are not complete.

**Current operational instruction:** Keep PR #18 Draft and unmerged; leave production learner-record access OFF; do not apply the proposed SQL, deploy R42 functions, configure production consent secrets, alter production metadata, upgrade Supabase, or deploy Hostinger files until the applicable gates and separate production authorization are complete.


---

## 8. Free-tier-first execution addendum — 2026-11-30

**This addendum supersedes the hosted-development-branch requirement in Sections 3 and 4 for the approved Free-tier path.** A Pro subscription or hosted Supabase development branch is not required for continued R42.1 engineering. Do not upgrade the organization or create another paid project for this plan.

### 8.1 Free-tier validation model

1. Use the disposable Supabase stack in GitHub Actions as the repeatable isolated integration environment. It runs real local Auth/JWT and the local Edge Functions against a generated timestamped migration.
2. Use PostgreSQL 17 schema/RLS/append-only tests and Deno checks on every PR update.
3. Keep the CI synthetic consent notice only in the temporary local CI environment. Never configure it in the hosted Einstein Minds project.
4. Before any live database change, take a manual logical backup with `scripts/backup-supabase-free-tier.sh`, review its SHA-256 manifest, preserve a second encrypted/off-device copy and complete the separate Auth/Storage/hosting protection steps below.
5. Rehearse restore into a disposable local environment. Do not restore to the linked production project.
6. The live Free-tier project may be used only for a **default-off installation/smoke stage** after backup, review and explicit change authorization. It is not a substitute for the isolated integration tests.
7. Keep production enrollment disabled until actual trusted eligibility, the approved production notice/hash, retention/deletion and manual acceptance are complete.

### 8.2 Logical backup helper and limitations

Run from the repository root on a trusted Mac/Linux workstation with Docker and the Supabase CLI installed:

```bash
bash scripts/backup-supabase-free-tier.sh
```

The helper prompts for the Einstein Minds PostgreSQL connection string without echoing it, stores the backup in a private timestamped folder under `~/Einsteinminds-backups/` by default, writes separate custom-role/schema/data dumps, and verifies SHA-256 checksums. Do not commit, email, or upload this folder to a GitHub artifact. Keep an encrypted off-device copy.

**Important scope limitation:** Supabase CLI database dumps exclude Supabase-managed `auth` and `storage` schemas and extension-created schemas by default. The recovery helper captures managed Auth/Storage DDL and rows with a direct PostgreSQL 17 `pg_dump` container because the Supabase CLI wrapper excludes those managed schemas. It keeps those outputs as separate inspection/data artifacts alongside the normal application data dump. The direct dump uses a private temporary `.pgpass` file mounted read-only; the password is not placed in Docker arguments. Storage object bytes are also downloaded separately and verified. A logical dump still does not contain Edge Function configuration/secrets, project settings, Auth provider settings or Hostinger files. This helper is therefore an expanded Supabase data recovery package, not a complete platform backup. Those other assets must be inventoried and separately protected. Official guidance: [Supabase database backups](https://supabase.com/docs/guides/platform/backups), [CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump), and [CLI backup/restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

### 8.3 Staged Free-tier production installation

**Stage 1 — Default-off infrastructure installation (separate production change authorization required):**

1. Freeze the exact approved commit and inspect all SQL/function/frontend hashes.
2. Complete the logical backup, separate Auth/Storage/Hostinger inventory and restore rehearsal.
3. Verify local CI is green on the exact SHA and run the local Supabase migration/auth integration successfully.
4. Review the R42 migration as additive only. Verify it creates only the intended new objects and does not alter existing learner workspace, billing, PayPal, resource data, roles or unrelated policies.
5. Apply the migration to the existing Free project only after explicit change authorization and backup confirmation. Verify the resulting tables, RLS, grants, append-only permissions and migration history.
6. Deploy `learning-record` and `learning-record-consent` with JWT verification enabled, after reviewing their exact source and dependencies. Verify deployed versions and source hashes.
7. Keep `LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED` unset/false; keep notice text/hash unset; do not set real account eligibility or grant consent.
8. Test only fail-closed status, missing-configuration and unauthorized paths with an authenticated internal test account. Confirm ordinary Ask Tutor remains unchanged. Do not attempt a real enrollment or learner evidence write.
9. Keep the frontend R42 feature hidden while these gates remain open. No learner records are to be collected at this stage.

**Stage 2 — Controlled feature activation (separate go/no-go authorization required):**

1. Complete trusted server-side eligibility provisioning and approve the exact production notice/policy text and SHA-256 hash.
2. Complete retention/deletion governance and implementation, manual desktop/mobile/accessibility/localization acceptance, and the child/guardian exclusion review.
3. Verify the production consent endpoint returns the exact approved notice only to verified eligible adults/learners when the workflow switch is enabled; confirm all other accounts are denied and supervised accounts are excluded.
4. Begin with a tiny allowlisted internal/adult test cohort only. Require affirmative unchecked-by-default consent. Validate grant, summary, review, export, withdrawal and post-withdrawal denial.
5. Expand only after observed data integrity, performance and Tutor-regression acceptance.

### 8.4 Operational efficiency on Free

- Do not make extra model-provider calls for record synchronization; evidence writes and summary reads must remain database operations.
- Fetch the summary on the relevant panel/route and the review queue only when the learner opens it.
- Keep history queries bounded and indexed; do not store raw chat text or historical conversation backfills.
- Monitor database size, Edge Function invocation volume, latency, and Auth/REST errors. Apply an approved retention policy before allowing durable record volume to grow.
- Keep all CI fixtures and backups out of the production browser bundle and Git repository.
- Preserve existing Ask Tutor and lesson progress behavior if an R42 request fails.

### 8.5 Updated release decision

A hosted Supabase development branch is **not a hard gate** for this Free-tier path. The following remain mandatory before Stage 1: exact-source review, green CI, verified backup scope, local restore rehearsal, additive migration review, and explicit production change authorization.

The following remain mandatory before Stage 2: trusted eligibility, approved notice/hash, retention/deletion, supervised-child exclusion, real user-flow acceptance, manual accessibility/localization acceptance, monitoring and a separate explicit feature-activation authorization.

**Current decision remains NO-GO for production changes and NO-GO for learner-record activation.** This addendum authorizes continued Free-tier preparation only; it does not apply SQL, deploy functions, change metadata/secrets, or upload Hostinger files.
