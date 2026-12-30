# Hostinger production deployment

This runbook describes the active Einsteinminds.com hosting configuration verified on 5 December 2026. GitHub `main` is the source of truth.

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

**Important:** GitHub Actions validation and Hostinger deployment are separate systems. Do not assume Hostinger waits for GitHub Actions to finish. The safety gate is the pull-request review and successful checks before merging to `main`.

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

1. Open Hostinger deployment history for the website.
2. Identify the last known-good completed deployment and confirm its commit.
3. Redeploy that known-good deployment using Hostinger's supported rollback/redeploy control.
4. Re-test the canonical and `www` URLs, sign-in and the key changed route.
5. Record the failed commit and reason before attempting another release.

A Git revert to `main` also triggers auto-deployment. Use it when the intended correction should become the new source-of-truth commit; use Hostinger history when an immediate restore of the previous completed build is required.

## Secrets and configuration

Do not add FTP passwords or production service-role/provider credentials to GitHub Actions for this deployment. Hostinger's GitHub authorization is handled by its connected deployment integration. Supabase service-role keys and AI provider credentials belong only in Supabase-managed server environment variables. Browser code must never contain service-role keys or private provider credentials.

## Operational notes

- SSL is active and HTTP-to-HTTPS redirection is enabled.
- Hostinger CDN is enabled. Clear the Hostinger/CDN cache when a verified deployment is complete but a stale frontend remains visible.
- Do not treat an empty Hostinger vulnerability-scan response as a complete security audit.
- The Hostinger runtime log endpoint may return no records; absence of log output does not prove that a particular request or feature succeeded.
