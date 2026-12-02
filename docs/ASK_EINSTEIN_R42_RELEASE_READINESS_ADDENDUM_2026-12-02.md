# R42 Release Readiness Addendum — Backup, Rollback, Mobile and Feature Preservation

Date: 2026-12-02  
Status: preparation only. No production change, production backup, device acceptance or restore rehearsal is claimed by this document.

## 1. Purpose and release boundary

This addendum supplements docs/ASK_EINSTEIN_R42_CONTROLLED_RELEASE_RUNBOOK_2026-11-30.md. It records the backup-helper compatibility correction and the concrete acceptance evidence still required before R42 can be released.

R42 must remain additive. It must not remove or replace unrelated Einstein Minds features, change PayPal or billing behavior, reset user quotas, alter production Auth settings, or weaken the current production Tutor service. No migration, Edge Function deployment, frontend deployment, branch merge or learner-record activation is authorized by this addendum.

## 2. Supabase CLI backup helper compatibility

Supabase CLI database-command target behavior differs by command. The current local-development workflow guide says `db dump` defaults to the linked remote project, and recommends passing `--linked` explicitly when the target must be unambiguous. For self-hosted/custom databases, the CLI reference documents `--db-url`. This helper uses:

- CLI 2.x: explicit `--db-url <database-url>`.
- CLI 3.x and later: explicit `--linked`, after the local repo has been linked with `supabase link --project-ref <ref>`.

For CLI 3.x+, the helper reads the linked project ref from `supabase/.temp/project-ref` (or `SUPABASE_PROJECT_REF_FILE`) and compares it with the project ref parsed from a standard Supabase direct or Session Pooler connection string. It refuses to dump if the linked ref and supplied URL do not match. Run the helper from the linked repository root. The connection string is used for target confirmation; the CLI command itself uses the explicitly linked project.

The helper creates separate role, schema and data dumps, applies restrictive local file permissions, writes a scope disclosure, and verifies SHA-256 checksums. It does not print the database password.

scripts/test-backup-helper.sh uses a mock CLI to exercise 2.x, 3.x and 4.x argument selection, linked-project mismatch rejection, the three dump calls, file permissions, checksums and scope disclosure. This is a mocked helper test. It is not a live Supabase dump and is not evidence that a database can be restored.

Current references:
- Supabase local development workflow (explicit `--linked` target): https://supabase.com/docs/guides/local-development/cli-workflows
- Supabase `db dump` reference: https://supabase.com/docs/reference/cli/supabase-db-dump

### Backup scope limitations

The Supabase CLI filters Supabase-managed auth and storage schemas and extension-created schemas. Therefore this logical backup does not include auth.users, Storage metadata or Storage object bytes. It also does not include Edge Function source/configuration, project secrets, Auth provider settings, DNS, custom-domain configuration or Hostinger website files/assets.

Treat the helper output as an application-database logical backup, not a complete platform backup. Protect excluded assets separately using an approved, privacy-controlled process. Never commit backup files, database URLs, credentials or learner personal data to GitHub, email or ordinary CI artifacts.

### Required restore rehearsal (not yet performed)

1. Use a disposable local Supabase/Postgres 17 environment, never the production project.
2. Generate a synthetic test dataset only; do not copy identifiable learner data into CI or a broadly accessible workstation.
3. Run the helper against an explicitly selected isolated test database after confirming the CLI's printed Target is the intended database.
4. Restore the role, schema and data files into the disposable local environment using the current Supabase restore procedure.
5. Verify expected application tables, representative row counts, RLS enablement/policies, grants, functions, triggers and extensions. Confirm application queries work under the intended roles.
6. Record exact CLI version, commands, target, hashes, row-count checks and restore outcome. Remove the disposable environment and securely dispose of local test data.
7. Record separate protection status for Auth, Storage objects, Edge Functions, settings/secrets and hosting files. A successful application-schema restore alone does not close the full backup gate.

No production backup or restore should be attempted as part of this rehearsal.

## 3. Rollback rehearsal requirements

Before any production change, capture and independently verify:

- The exact current Hostinger production root files and every referenced local asset, including .htaccess, index.html, CSS and JavaScript; retain a timestamped copy and SHA-256 manifest outside GitHub.
- The exact currently deployed production agent and agent-tutor-preview source bundles, version numbers, JWT verification settings and source fingerprints.
- Current database migration state, relevant configuration/secret names (not secret values), Auth provider/redirect configuration and applicable Storage bucket/object inventory.
- The approved release artifact SHA and the prior known-good artifact SHA.

The existing agent-rollback-v45 function is not assumed to be an exact rollback of the currently deployed production agent v62 or agent-tutor-preview v50. Its presence is not rollback evidence. Restore the exact captured source/version or use a separately validated rollback procedure.

The R42 schema/evidence ledger is append-only. Rollback must disable the R42 UI/service path or restore the prior Tutor implementation as appropriate; it must not drop R42 tables or delete consent/evidence history as a shortcut. Preserve records for governed retention, investigation or an approved deletion request.

The rehearsal must demonstrate restoration to an isolated target, verify source hashes and smoke-test ordinary Ask Einstein after rollback. Do not restore a production database or overwrite the live Hostinger root during a rehearsal.

## 4. Real mobile product acceptance — blocked until a staging frontend exists

The isolated R42 Supabase project is Einsteinminds-R42-Staging (ndbqwonnbxhrcgzhnulb). The current feature-branch index.html still embeds the production Supabase project URL and production publishable key. The hosted /r42-staging-callback/ page is a narrow authentication/assessment test harness, not the full Einstein Minds app.

Therefore, testing the current production-bound frontend is not valid R42 mobile staging acceptance. First prepare a separate static staging copy of the actual feature-branch frontend, configured only with the staging project URL and its staging publishable key. Keep it under a dedicated staging path or host; do not replace the production root and do not copy a service-role/secret key into any browser file.

After the staging frontend is available, test at minimum:

- iOS Safari and Android Chrome on real devices, plus responsive widths near 375, 390 and 430 CSS pixels and tablet width.
- Sign-in, session refresh, sign-out, navigation drawer, back navigation, orientation change, keyboard opening, safe-area spacing, scrolling and modal/popup dismissal.
- Ask Einstein: new conversation, message submission, follow-up questions, interactive tutor start/end, lesson continuity after navigation/reload, and no duplicate/lost messages.
- R42 consent: notice display, explicit grant, status refresh, withdrawal, blocked follow-up writes and correct behavior when a request is interrupted.
- Assessment behavior: unaided check, hint-supported check, same-question retry, genuinely new question, duplicate submission and server-record consistency.
- Learning insights, mastery summary, learning pathway, diagnostic/readiness panels and review queue.
- Existing imports/exports, conversation backup/restore controls and admin-only restrictions.
- Search popup open/close and outside-click behavior, language switching, light/dark theme, Settings/legal pages and support contact.
- Keyboard accessibility, visible focus, VoiceOver/TalkBack reading order, reduced motion, touch target size and readable error/empty/offline states.

For every test, record device/browser/version, viewport, steps, expected result, actual result and evidence. A successful desktop callback test, code inspection or browser resize alone does not pass this gate. Child/supervised accounts remain excluded until separate guardian-authority and child-privacy governance is implemented and independently reviewed.

## 5. Existing feature preservation checklist

The release candidate must be regression-tested against the complete existing platform, not only the R42 assessment endpoint. At minimum verify:

- [ ] Main home/dashboard and navigation; sidebar expand/minimize behavior.
- [ ] Sign-up, age gate, onboarding, sign-in, password/session behavior and account settings.
- [ ] Ask Einstein normal chat, tutor mode, new conversation, conversation history and thread continuity.
- [ ] Interactive lessons, progress persistence after navigation/reload, end lesson and new lesson.
- [ ] Learning insights, mastery, pathway, diagnostics/readiness and review surfaces.
- [ ] Import/export, conversation export selection and admin-only backup import/export.
- [ ] Search, popup close button, outside-click close, mobile popup behavior and keyboard shortcut behavior.
- [ ] Resource/knowledge index, provider directory, links and search.
- [ ] Knowledge domains, learning games, assessment, portfolio and focus/screen-time tools.
- [ ] Language switching/localization, light/dark theme, accessibility and reduced motion.
- [ ] Settings, Terms, Privacy, support pathways and Hello@einsteinminds.com contact.
- [ ] Existing PayPal/subscriptions, billing, quotas, authentication and unrelated Edge Functions remain unchanged.
- [ ] No Classic workspace, feature, icon, button or data path is removed unless separately approved and documented.

A test passes only when it has a recorded result in the candidate environment. Presence in source code is not a product acceptance pass.

## 6. GitHub release controls

At the time of preparation, repository main is unprotected and PR #21 targets feature/ask-einstein-r42-learning-intelligence, not main. PR #21 is a security implementation review against that feature branch; it is not itself the final production release PR.

Before production release, configure a main branch rule requiring pull requests, at least one independent approval, resolution of review conversations and successful release validation. Block force pushes and branch deletion. Confirm the required status-check name against an actual successful run before making it mandatory. Do not assume this has been configured; the connected GitHub actions available for this task are read/PR operations and have not changed repository protection settings.

After the R42 security PR and other release prerequisites are resolved, inspect the full feature-branch-to-main diff as a separate release candidate. The feature branch is substantially ahead of main; do not assume that merging PR #21 alone publishes the accumulated feature branch. Freeze one reviewed SHA and produce an artifact manifest before deployment.

## 7. Current disposition

- Backup helper: source correction prepared and mocked version-matrix test passed locally in the isolated work session.
- Live Supabase backup: not run.
- Real restore: not run.
- Full frontend staging copy: not yet prepared.
- Mobile app acceptance: not run.
- Complete rollback rehearsal: not run.
- GitHub branch protection: not configured.
- Independent human review: still pending on PR #21.
- Production approval: not granted; production remains unchanged.

References:
- Supabase CLI v3 migration guide: https://supabase.com/docs/guides/local-development/cli/migrating-to-v3
- Supabase db dump CLI reference: https://supabase.com/docs/reference/cli/supabase-db-dump
- Supabase backup guidance: https://supabase.com/docs/guides/platform/backups
- R42 controlled release runbook: docs/ASK_EINSTEIN_R42_CONTROLLED_RELEASE_RUNBOOK_2026-11-30.md
