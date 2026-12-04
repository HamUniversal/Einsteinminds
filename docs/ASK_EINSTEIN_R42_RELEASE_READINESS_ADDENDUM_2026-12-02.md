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

## 4. Staging frontend and mobile product acceptance — prepared, not yet hosted

The isolated R42 Supabase project is Einsteinminds-R42-Staging (ndbqwonnbxhrcgzhnulb). A dedicated noindex copy of the complete feature-branch frontend has been prepared in [PR #33](https://github.com/HamUniversal/Einsteinminds/pull/33), under `staging/r42-app/index.html`. Source inspection confirmed that it uses only the staging project URL and staging publishable key; it contains no production project reference, production publishable key, service-role key or secret key. The staging app's workspace, session preference, parent-managed cache and saved-resource cache keys are separately namespaced so they do not collide with production local-storage data. The only shared same-origin key is the short-lived `r42_staging_auth` session handoff intentionally written by the existing callback and consumed/cleared by the staging app in the same tab.

Four additional Edge Functions have now been deployed to the staging project as version 1, all ACTIVE:

- `platform-api`: authenticated staging-user summary/profile/workspace support only; uses the caller's staging JWT and RLS-scoped client, returns free/non-admin staging entitlement, and disables privileged/admin/contribution/provider-review operations.
- `resource-search`: two static synthetic Mathematics and Science fixtures; no production directory data or database read.
- `provider-introduction`: fixed synthetic metadata for those fixture IDs; no external HTTP request and no database cache write.
- `resource-outbound`: reserved `example.org` / `example.com` links only; no provider redirect or click-tracking write.

These services are test fixtures, not production backend parity. The staging project intentionally does not contain `paypal-subscriptions` or `paypal-webhook`; no PayPal secret, live billing, production provider data, production learner record, service-role key or production function source was copied. Admin functions, live contribution/provider workflows, production catalogue queries, provider crawling and click analytics remain unavailable in staging.

The staging database now has separate `profiles` and `user_workspaces` tables. RLS is enabled on both with three owner-scoped policies per table. A follow-up grant-hardening migration removed inherited broad privileges; the verified authenticated grants are SELECT, INSERT and UPDATE only, with no DELETE or TRUNCATE permission. These tables contain staging-account data only.

The functions are deployed and the schema/grants are verified, but the frontend has **not** been uploaded to Hostinger and no browser-level integration or real-device mobile acceptance has been performed. A function inventory showing ACTIVE status is not the same as a successful authenticated browser test.

### Required Hostinger staging upload

After reviewing PR #33, upload only its `staging/r42-app/index.html` file to the dedicated path `public_html/r42-staging-app/index.html`. Create the `r42-staging-app` folder if needed. Do not replace `public_html/index.html` or modify `classic/`, `upgrade-preview/`, or `r42-staging-callback/`.

The callback flow uses same-origin, same-tab session storage: sign in first at `https://einsteinminds.com/r42-staging-callback/`, then navigate in that same tab to `https://einsteinminds.com/r42-staging-app/`. Do not open the staging app in a new tab for this handoff, and never paste or share a session token.

### Required real mobile acceptance (not yet performed)

Once hosted, test on real iOS Safari and Android Chrome devices, plus responsive widths near 375, 390 and 430 CSS pixels and tablet width. At minimum verify:

- Sign-in, same-tab session handoff, refresh, sign-out, navigation, back navigation, orientation, keyboard, safe areas, scroll, popup dismissal and network error handling.
- Ask Einstein: new conversation, prompt submission, follow-ups, interactive tutor start/end, lesson continuity after navigation/reload, and no duplicate/lost messages.
- R42 consent: notice display, explicit grant, status refresh, withdrawal, blocked follow-up writes and interrupted requests.
- Assessment: unaided check, hint-supported check, retry, new question, duplicate submission and server-record consistency.
- Learning insights, mastery, pathway, diagnostic/readiness, review queue and existing conversation/history persistence.
- Profile/workspace persistence, resource search/detail, fixture metadata and the safe fixture outbound behavior.
- Import/export and admin-only backup controls; verify staging explicitly remains non-admin.
- Search popup/outside-click behavior, translation, themes, Settings/legal/support pages and `Hello@einsteinminds.com`.
- Keyboard access, visible focus, VoiceOver/TalkBack reading order, reduced motion, touch targets and readable error/empty/offline states.

Record device/browser/version, viewport, steps, expected result, actual result and evidence for every check. The staging service fixtures intentionally do not test live subscriptions, PayPal checkout/webhooks, production catalogue content, admin workflows, live provider introductions or click analytics; those require separately designed staging implementations with synthetic data and non-production credentials. A desktop callback test, code inspection or browser resize alone does not pass this mobile gate. Child/supervised accounts remain excluded until guardian authority and child-privacy governance have been implemented and independently reviewed.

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
- Full frontend staging copy: prepared in PR #33, with no Hostinger upload yet.
- Isolated staging fixture backend: four version-1 Edge Functions deployed and active; profile/workspace schema and restricted RLS grants verified. This is limited test support, not production backend parity.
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


## 8. Backup assurance preflight — 2026-12-02

The connected Einstein Minds organization was checked read-only and reports the **Free** plan. The staging project is active and healthy, but its development-branch inventory is empty. Supabase's current Free-plan documentation states that daily automatic database backups and downloadable managed backups are not included; Point-in-Time Recovery and restore-to-new-project are paid-plan capabilities. No paid feature was enabled and no project was created.

A read-only inventory snapshot was captured from the staging project before any backup rehearsal:

- Application tables: 7; all 7 have RLS enabled.
- Application data: 18 learning-evidence events, 10 assessment sessions, 1 consent event, 1 profile, 1 workspace; entitlement and PayPal subscription tables are empty.
- Public RLS policies: 8; public functions: 3; public triggers: 0.
- Auth users: 1.
- Storage buckets: 1; Storage objects: 0.
- Database engine: PostgreSQL 17.12.

This is an inventory baseline only—not a backup. It contains no learner identifiers or row contents.

### Synthetic restore automation added

The following source-only additions are on this branch:

- `scripts/restore-supabase-free-tier.sh` — verifies the SHA-256 manifest, requires a standard Supabase target ref and explicit confirmation, refuses the existing Einstein Minds production and staging refs, and refuses a non-empty public schema. It restores roles, schema and data in order; it does not restore excluded platform assets.
- `docs/R42_FREE_TIER_BACKUP_RESTORE_RUNBOOK.md` — operator instructions, safety boundaries, included/excluded scope, and exact backup/restore procedure. The live restore steps are deliberately blocked until a separate empty target is available.
- `scripts/test-postgres-restore-roundtrip.sh` — creates synthetic source data on one PostgreSQL 17 server, exports role/schema/data files, invokes the guarded restore helper against a separate PostgreSQL 17 server, and checks row equality, RLS, policy, grants, index, function and trigger preservation.
- `.github/workflows/r42-backup-restore.yml` — provisions two separate ephemeral PostgreSQL 17 service containers and runs both the mocked Supabase CLI helper tests and the synthetic restore round-trip test on pushes to this branch.

The test uses synthetic fixture rows only. It does not connect to Einstein Minds staging or production, does not export real learner data, and does not prove that the Supabase CLI helper can access a live hosted project. The workflow file has been committed; its run result must be inspected before marking the synthetic restore check passed.

### What is still required for the live backup gate

1. Run the Free-tier logical backup helper against the explicitly linked **staging** project from a trusted local workstation with the Supabase CLI and Docker installed. Use the hidden password prompt; do not paste a database URL or password into chat or GitHub.
2. Verify every file and SHA-256 checksum, and retain the output in a private, encrypted location outside GitHub. The current helper creates permission-restricted plaintext SQL files, so local disk encryption and an encrypted off-device copy are required; file permissions alone are not encryption.
3. Restore that backup only into a separately provisioned, empty disposable PostgreSQL/Supabase target. Never restore over the existing staging project, and never point a rehearsal at production.
4. Compare restored schema, table row counts, RLS policies, grants, functions, triggers, sequences and required extensions against the source inventory. Record the target ref, CLI version, dump hashes, restore results and cleanup.
5. Separately document the protection and recovery method for the one Auth user, Storage bucket configuration/objects, Edge Function bundles and settings/secrets, Auth provider/redirect configuration, and Hostinger website assets. The logical helper does not include these platform assets.

A real hosted restore rehearsal is **blocked at present** because this organization is Free, has no Supabase development branches, and no separately authorized restore target is available. Do not create a paid project or enable a paid add-on without the user's explicit approval of the cost. Do not use the Supabase project-restore action against the existing staging project as a substitute for an isolated rehearsal.

**Current disposition:** synthetic PostgreSQL restore test prepared; CI result pending verification; hosted staging logical backup not yet taken; hosted restore not performed; full platform backup remains incomplete. Production remains unchanged.


## Synthetic backup/restore CI result — PASS, 2026-12-02

GitHub Actions [run #46892520614](https://github.com/HamUniversal/Einsteinminds/actions/runs/46892520614) (run number 24) completed successfully. The workflow ran the mocked Supabase CLI compatibility tests and an isolated two-server PostgreSQL 17 round-trip using synthetic fixture data only. The output confirms:

- All SHA-256 manifest entries verified.
- Custom role, schema and data files were restored into the second database.
- Source and restored row signatures matched.
- Restored RLS, policy, grants, index, function and trigger checks passed.
- The restricted reader role could select the expected rows.
- Both ephemeral PostgreSQL service containers were removed by job cleanup.

This closes the **synthetic restore logic** check only. No hosted Supabase database was exported or restored. The hosted staging backup and restore gates remain open because the Free-plan organization has no separate empty restore target available. Do not restore over the current staging project or production.



## Restore guard and Supabase privilege hardening — PASS, 2026-12-02

GitHub Actions [run #46895854152](https://github.com/HamUniversal/Einsteinminds/actions/runs/46895854152) (run number 33) completed successfully:

- Mocked CLI compatibility and backup-scope tests passed.
- The restore guard refused both the existing Einstein Minds production and staging refs before any restore SQL ran.
- The restore guard refused a non-empty target before any restore SQL ran.
- The PostgreSQL 17 synthetic round-trip passed after testing that broad target default privileges do not carry over to the restored public table for `anon` or `authenticated`.
- Role, schema, data, RLS, policy, grants, index, function, trigger and row-content checks passed.
- The workflow removed its disposable PostgreSQL service containers.

The current restore helper uses one transaction, revokes target default table grants to `anon` and `authenticated` before schema creation, and disables triggers during the data import. This hardens the **synthetic restore procedure** only. No live hosted staging database backup or restore has been performed. The live backup and separate hosted restore target remain release gates.



## Staging-only backup target allowlist — 2026-12-02

The live backup helper now pins its expected connection target to the isolated R42 staging project ref and refuses any other project ref before creating backup files or invoking the Supabase CLI. This check runs for both CLI 2.x (`--db-url`) and CLI 3.x+ (`--linked`); CLI 3.x+ also requires the local linked project ref to match the supplied connection string.

A mocked regression case was added to `scripts/test-backup-helper.sh` proving that a CLI 2.x production connection string is refused before any dump command runs. CI result for this newest allowlist addition is pending verification.



## Final staging-only backup-source allowlist CI — PASS, 2026-12-02

GitHub Actions [run #46896438506](https://github.com/HamUniversal/Einsteinminds/actions/runs/46896438506) (run number 40) completed successfully:

- The mocked Supabase CLI compatibility tests passed for CLI 2.x, 3.x and 4.x.
- The CLI 2.x explicit-URL path refused a production connection string before running any dump.
- The protected production and staging restore refs were refused before SQL execution.
- The restore guard refused a non-empty public schema.
- The hardened synthetic PostgreSQL 17 round-trip passed, including the default-privilege checks for `anon` and `authenticated`.
- All disposable CI database containers were cleaned up.

The backup helper is therefore source-locked to the R42 staging project in both supported CLI command paths. This is a tooling/CI pass only. **No live staging database export has yet been run**; the first actual backup still must be created locally using the hidden Terminal prompt for the database connection string.

