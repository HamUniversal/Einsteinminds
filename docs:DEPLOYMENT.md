# Deployment Guide

## Production — Hostinger

Einstein Minds production is hosted on **Hostinger** at:

- https://einsteinminds.com/
- https://www.einsteinminds.com/

The production source of truth is the GitHub repository `HamUniversal/Einsteinminds`, branch `main`. Hostinger Git auto-deployment is enabled, so merging to `main` triggers a production build. Never merge solely because a local build succeeded; require exact-head GitHub Actions validation and release approval first.

**Canonical runbook:** [DEPLOYMENT-HOSTINGER.md](DEPLOYMENT-HOSTINGER.md)

## Release rules

1. Develop on a dedicated feature/security branch.
2. Open a pull request to `main`.
3. Require full exact-head CI success and review the entire file diff.
4. Keep staging Supabase refs, synthetic fixtures and preview-only code out of the production branch.
5. Treat the merge to `main` as the production release action.
6. Verify the Hostinger deployment completed from the expected commit, then smoke-test the live domain.
7. Record the build identifier, source SHA and test outcome.

GitHub Actions validation and Hostinger deployment are separate systems. Do not assume Hostinger waits for CI before reacting to a push to `main`.

## Other hosting providers

Netlify, Vercel, Cloudflare Pages and GitHub Pages are not the production host. Use them only for isolated previews or explicitly approved alternate deployments. Do not connect any of them to the production domain or change DNS as part of a normal application release.

## Environment and secret boundary

The browser SPA uses a Supabase project URL and public publishable key. That key is designed for browser use and is not a service-role credential. Groq, PayPal, Supabase service-role and webhook secrets must remain in managed server-side secret stores (primarily Supabase Edge Function secrets). Never place them in `index.html`, browser JavaScript, Git or public build artifacts.

The Hostinger Node.js environment-variable inventory was empty in the 18 December 2026 read-only audit. Do not populate it with provider credentials merely to make the list non-empty.

## Post-deployment checklist

- [ ] Hostinger build is completed and its source SHA matches the approved merge commit.
- [ ] Both canonical and `www` URLs serve the release over HTTPS.
- [ ] Home loads and required mascot/logo/favicon assets resolve.
- [ ] Client-side routes work after direct navigation and refresh.
- [ ] Sign-in and session persistence work.
- [ ] Ask Einstein returns a confirmed provider response for an authorized test session.
- [ ] Explore/resource search returns published catalogue content.
- [ ] Settings and the changed feature work as intended.
- [ ] No staging-only controls or account-export paths are exposed to learners.
- [ ] Rollback target and evidence are recorded.

See [docs/PRODUCTION_ARCHITECTURE_CURRENT_AND_TARGET_2026-12-18.md](docs/PRODUCTION_ARCHITECTURE_CURRENT_AND_TARGET_2026-12-18.md) for the dated current/target system map.
