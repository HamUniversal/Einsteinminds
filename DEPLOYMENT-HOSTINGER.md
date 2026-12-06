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

The Hostinger build observed for production cloned `main`, installed the declared npm dependency, published the site files and completed the deployment. The package currently pins `node-forge` to `1.4.4`.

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

The root Home page uses owner-supplied image files stored in Hostinger at `public_html/assets/mascots/`:

| File | Bytes | Use |
| --- | ---: | --- |
| `einstein.png` | 1,576,388 | Transparent Home mascot |
| `mira.png` | 2,008,906 | Transparent Home mascot |
| `einsteinminds logo black.png` | 487,868 | Light-mode logo |
| `einsteinminds Logo white.png` | 554,571 | Dark-mode logo (capital “L” is part of the exact filename) |
| `einsteinminds favicon.jpeg` | 206,364 | Circular browser favicon and touch icon |

These five uploaded images are not committed to Git. Hostinger's Git-triggered deployment publishes tracked repository contents and may remove these manually uploaded files. After every production deployment, upload or verify all five exact files again in `assets/mascots/` before considering the image portion of the release complete. The `.htaccess` allow-list exposes only these approved image paths before the broad assets-directory deny rule. The mascot loader uses the exact lowercase PNG filenames first and retains the existing WebP files as fallbacks. Do not substitute the old WebP files for the transparent PNG mascots.

## Application files and routing

- `index.html` is the root dashboard document.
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
