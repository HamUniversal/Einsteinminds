# Hostinger production deployment

This runbook describes the active Einsteinminds.com hosting configuration re-verified on 18 December 2026. GitHub `main` is the source of truth, and every merge to `main` is a production deployment trigger.

## Current deployment configuration

- Domain: `einsteinminds.com` (the `www` hostname is also configured).
- Document root: the domain's `public_html` directory.
- Source: GitHub repository `HamUniversal/Einsteinminds`.
- Branch: `main`.
- Deployment method: Hostinger's connected GitHub deployment.
- Automatic deployment: enabled.
- Hostinger website type: Node.js, runtime 22, app type `other`.
- Build command: none configured.
- Node.js entry file / custom start command: none configured.
- Repository root contains the production `index.html`, `.htaccess` and required root-level files. The dashboard is a browser application; the Node.js runtime label does not mean a separate custom Node server is required.

The latest observed production build cloned `main` and published successfully while `main` still pinned `node-forge` 1.5.0. PR #202 updates the direct dependency, npm override, lockfile and CI assertions to 1.6.0; the production site must not be considered patched until that PR passes validation, merges and Hostinger confirms the new deployment.

## Release procedure

1. Make changes on a dedicated branch. Do not edit production files directly in hPanel for ordinary application releases.
2. Open a pull request targeting `main`.
3. Wait for the repository's GitHub Actions validation to complete successfully on the pull request.
4. Review the changed files and confirm that the PR does not include staging Supabase configuration, secrets, user records or unrelated work.
5. Merge only after the checks are green and the release is approved.
6. Hostinger auto-deployment is enabled, so the merge to `main` triggers the production deployment. Check Hostinger deployment history and confirm the deployed commit and final status.
7. Smoke-test both `https://einsteinminds.com/` and `https://www.einsteinminds.com/`, then test Home, Ask Einstein, a client-side route refresh, sign-in and the changed feature.

**Important:** GitHub Actions validation and Hostinger deployment are separate systems. Do not assume Hostinger waits for GitHub Actions to finish. The current `main` branch is unprotected, so direct pushes may bypass PR checks and deploy immediately. An owner must add a `main` branch ruleset (Repository Settings → Rules → Rulesets): require PRs, require the `validate` status check, block force pushes and deletion, and enforce for administrators. Require one approval only when a second maintainer is available.


## Production deployment evidence snapshot — 18 December 2026

- Latest completed Hostinger build: `01a27aba-0b8f-7a10-85d8-bc68ab11a08f`.
- Deployed Git commit: `d9ceff6e5e5ed3230f8700819781984bee4c1d59`, matching the current GitHub `main` head at the read-only verification time.
- Build completed on 15 December 2026 at 17:22 UTC. Source was cloned from `HamUniversal/Einsteinminds:main`; Node.js 22 and npm were used; no build script, output directory, entry file or `.env` file was configured.
- The Hostinger Node.js environment-variable list returned **zero variables**. The browser bundle contains only the Supabase project URL and public publishable key required by the browser SDK. The Groq and PayPal credentials are consumed by Supabase Edge Functions and must remain in Supabase-managed server secrets. Do not copy a service-role, Groq, or PayPal secret into Hostinger or browser code.
- Hostinger SSL is active, HTTP-to-HTTPS redirect is enabled, CDN is enabled, and Hostinger server-side cache is disabled.
- The deployed document root contains the Git checkout and source/development folders as well as the browser app. The current `.htaccess` blocks `.git`, `.github`, `.env`, package manifests, source directories (`supabase/`, `scripts/`, `docs/`, `schemas/`, `tests/`, `domain-packs/`) and internal file extensions. It did not yet explicitly block the root `node_modules/` directory at this snapshot; draft PR #145 adds that deny rule and a CI regression test.
- The public HTTP status of those protected paths was not independently verified during this read-only audit. Treat the `.htaccess` rules as configured policy until external HTTP probes confirm the expected denial responses.
- The read-only GitHub `GET /branches/main` response reports `protected: false`; required-status-check enforcement is `off`, and the repository Rulesets API returns an empty list. This confirms that `main` currently has no active branch-protection rule or ruleset. The detailed classic branch-protection endpoint is not accessible to the current integration (HTTP 403), so repository settings must be changed by an owner with administration permission.

### Release-control rule

1. All source changes go through a non-draft PR targeting `main`.
2. The exact PR head must pass the full GitHub Actions workflow.
3. A reviewer checks the source diff, production/staging Supabase references, secrets boundary, migrations and rollback path.
4. Only after approval is the PR merged. This merge triggers Hostinger auto-deployment; GitHub Actions success is not itself a Hostinger deployment gate.
5. Verify that Hostinger reports a completed build from the expected merge commit.
6. Verify the canonical domain and `www`, then run safe smoke checks for Home, authentication, Ask Einstein, Explore/resource search, settings and the changed behavior. Use sandbox/synthetic tests for payment events; never replay real payment webhooks as a smoke test.
7. Record the deployment UUID, source SHA, completed status and smoke-test result.

### Target improvement

The safest long-term deployment shape is a curated, CI-produced static artifact containing only the runtime files required by the SPA and approved public assets. The current Hostinger integration publishes the repository root, including development folders and Git metadata; `.htaccess` is presently the protection boundary. Do not change Hostinger's deployment directory or deploy type until an artifact has been built, validated against the live SPA, checked for every referenced asset, and verified in an isolated preview. The app is currently a browser SPA and has no configured custom Node.js server entrypoint.

## Home mascot, logo and favicon assets

The production Home page assets are committed to Git at `assets/mascots/` and are included in Hostinger's automatic deployment from `main`. The deployed files and exact case-sensitive names are:

| File | Bytes | Use |
| --- | ---: | --- |
| `einstein.webp` | 18,822 | Transparent 768px Einstein Home mascot master |
| `mira.webp` | 18,426 | Transparent 768px Mira Home mascot master |
| `einsteinminds logo black.png` | 4,201 | Light-mode logo |
| `einsteinminds logo white.png` | 6,023 | Dark-mode logo |
| `einsteinminds favicon.jpeg` | 105,852 | Owner-supplied circular favicon artwork |
| `einstein.webp` | 18,822 | Legacy mascot fallback |
| `mira.webp` | 18,426 | Legacy mascot fallback |

The Home mascot loader uses the committed lowercase transparent WebP files as its only source; it never selects the older low-resolution PNG copies. The browser and touch icons use the existing circular favicon JPEG, converted to PNG at runtime; the root `favicon.svg` references the same versioned asset. The `.htaccess` allow-list exposes these approved paths before the broad assets-directory deny rule.

Do not manually upload or replace these files after a normal Git deployment: their tracked repository versions are the source of truth. After each production deploy, verify the mascot, logo and favicon paths in the deployed folder and smoke-test the Home page in both themes. Do not replace the transparent WebP master files with the obsolete low-resolution PNG copies.

## Application files and routing

- `index.html` is the root dashboard document and compact static shell.
- `einsteinminds-app.js` contains the main browser application. The shell loads it from the same origin at the original end-of-document script position with a versioned URL; do not add `async` or `defer`, which would change the existing boot order. Bump the query-string version whenever this file changes.
- `.htaccess` sets the directory index, SPA fallback, protected source-folder rules, selected response headers and cache directives.
- The production app uses the root-level assets and files committed for the current build. Do not delete, rename or replace files based only on their apparent age.
- The legacy workspace is preserved under `/classic/`; it is not the source for the root production app.
- `docs/`, `scripts/`, `tests/` and `supabase/` are source/development directories and are blocked from direct browsing by the root `.htaccess` rules.

## Validation commands

Run the repository's CI checks rather than relying only on a visual smoke test:

```bash
npm ci --ignore-scripts --no-audit --no-fund
node scripts/validate-release.mjs
node scripts/validate-mascots.mjs
node scripts/validate-tutor.mjs
```

The GitHub Actions workflow also type-checks the relevant Deno Edge Functions and runs isolated database, RLS, Auth/JWT and local Edge Function integration tests. A green CI run does not replace production smoke testing.

## Rollback

A rollback is a production release and must preserve database/schema compatibility.

1. Stop additional merges to `main` while the incident is assessed.
2. Record the current live Hostinger build UUID and source SHA, then identify the last known-good completed build and its source SHA.
3. Prefer a reviewed Git revert or a narrowly scoped fix-forward PR against `main`. Require exact-head CI and approval before merging; Hostinger auto-deployment will publish the resulting commit.
4. Confirm the new Hostinger build completed from the expected revert/fix-forward commit.
5. Re-run the canonical and `www` URL checks, sign-in/session persistence, Ask Einstein with an authorized test account, Explore/resource search, and the affected feature.
6. Record the incident cause, failed and restored SHAs, build UUIDs, and smoke-test evidence before resuming normal merges.

Do not restore a database backup to roll back a frontend-only issue. Database migrations and Edge Function deployments have separate compatibility and rollback considerations; never assume a Git revert reverses a database migration, Supabase function version, provider-side action or external side effect. A Hostinger history-based redeploy control was not independently verified in this audit, so do not rely on it as the only rollback mechanism.

## Secrets and configuration

Do not add FTP passwords or production service-role/provider credentials to GitHub Actions for this deployment. Hostinger's GitHub authorization is handled by its connected deployment integration. Supabase service-role keys and AI provider credentials belong only in Supabase-managed server environment variables. Browser code must never contain service-role keys or private provider credentials.

## Operational notes

- SSL is active and HTTP-to-HTTPS redirection is enabled.
- Hostinger CDN is enabled. Clear the Hostinger/CDN cache when a verified deployment is complete but a stale frontend remains visible.
- Do not treat an empty Hostinger vulnerability-scan response as a complete security audit.
- The Hostinger runtime log endpoint may return no records; absence of log output does not prove that a particular request or feature succeeded.
