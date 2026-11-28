# Einstein Minds — Hostinger production deployment

Production site: https://einsteinminds.com/

## Current release record (2026-11-28)

- Frontend release: R3.4 root dashboard promotion.
- Current homepage: repository-root `index.html`.
- Previous workspace: `classic/index.html`.
- Root routing/security: `.htaccess`.
- Classic workspace support files: `auth-route-guard.js`, `einsteinminds-resource-network.js`, `resource-network-core.js`, and `resource-network.css` at the repository root.
- Supabase project: `fxxjainrhtdezyzbqynn`.
- Production AI Tutor Edge Function: `agent` v46, JWT verification enabled.
- Preview Tutor: `agent-tutor-preview` v34; source fingerprint matched production v46 at the time of release verification.
- Rollback function: `agent-rollback-v45` v1, JWT verification enabled. Its exact deployed source is archived in `supabase/functions/agent-rollback-v45/index.ts`.
- Production Tutor source is archived in `supabase/functions/agent/index.ts`.

## Site layout

The root dashboard is a standalone HTML document with inline application code and a browser-safe Supabase publishable key. It does not depend on the old `assets/` directory.

The classic workspace is served from `/classic/index.html`. It loads the following root-level support files:

- `/resource-network.css`
- `/resource-network-core.js`
- `/einsteinminds-resource-network.js`
- `/auth-route-guard.js`

Do not remove these root-level support files while the classic workspace remains available. Do not delete the `classic/` directory unless the user explicitly retires the classic workspace.

## Hostinger deployment safety

The production website has previously been updated by manual File Manager uploads. Hostinger also has a GitHub deployment integration associated with this repository. Before enabling or triggering a Git deployment, confirm in hPanel:

1. Which website type is configured (static/PHP or Node.js Web App).
2. The exact deployment source branch and commit.
3. The deployment root/destination directory.
4. Whether automatic deployment is enabled.
5. Whether the deploy process removes files not present in the repository.

Do not trigger a deployment from an unreviewed branch. Back up the current `public_html` before deployment. The approved frontend root is this repository's `index.html`; preserve the `classic/` folder and the four root-level support files above.

No GitHub Actions FTP deployment is configured by this release. The malformed historical workflow under `.github/workflows/.github/workflows/` is intentionally removed; do not recreate it as a production FTP workflow. Hostinger's own integration, if used, must be explicitly reviewed in hPanel.

## Supabase safety

The browser may contain only the project URL and publishable/anon key. Never commit a service-role key, secret API key, database password, or JWT signing secret. Supabase Edge Function secrets remain managed in Supabase.

No database schema migration is included in R3.4. No Edge Function redeployment is required to publish the archived source files; the production Tutor v46 is already active.

## Release verification

Before a production Git deployment:
- Review the complete pull-request diff.
- Confirm the homepage, classic workspace, .htaccess and support files are present.
- Run JavaScript syntax checks on the root-level support files.
- Confirm the release preview is accessible and browser-tested.
- Verify the live site after deployment with cache-busting URLs.
- Keep the v45 rollback function and a copy of the previous Hostinger files.

The Netlify PR preview for this repository may be private and is not the production hosting path. A successful Netlify deployment status alone does not verify Hostinger.
