# Einstein Minds R42 staging app — manual Hostinger upload

**Environment: staging only. Never upload this folder over the production root.**

Source: `feature/ask-einstein-r42-learning-intelligence` at `76179f5764c7d6c871d0396c807e59c609ffd953`.

## Contents

- `index.html`: the full single-file Einstein Minds app shell, with the embedded Supabase backend changed to the isolated `Einsteinminds-R42-Staging` project.
- The file title and metadata say R42 STAGING, and search indexing is disabled.
- It contains no production Supabase project ref or production publishable key.
- It uses only the staging project's public publishable key. No service-role or secret key is included.
- Supabase JS URL-session detection is enabled in the app, and the app includes a password-recovery screen that calls `auth.updateUser({ password })` after a verified recovery link returns.
- A backward-compatible, optional `r42_staging_auth` session handoff reader remains in the app, but the normal current flow uses the Supabase callback URL directly. Do not manually edit browser storage or paste tokens.

## Home mascots — 2026-12-04

This staging-only copy now includes the verified Einstein and Mira home greeting panel, 14-language rotation, transparent image rendering and root-safe loading. It loads the two public mascot images from `/assets/mascots/einstein.webp` and `/assets/mascots/mira.webp`, which are deployed at the production site's public root and are shared static artwork only. No staging Supabase configuration, key, Auth callback, workspace storage key or Edge Function was changed by this frontend update.

To keep production and staging separate, upload only the packaged `index.html` to the staging folder below. Do not upload the production root `index.html` to this staging path.

## Hostinger placement

Create only this new folder:

`public_html/r42-staging-app/`

Upload this branch's `staging/r42-app/index.html` as:

`public_html/r42-staging-app/index.html`

Do not overwrite `public_html/index.html`, the `classic/` folder, `upgrade-preview/`, `r42-staging-callback/`, or any existing production file.

Staging app URL after upload:

`https://einsteinminds.com/r42-staging-app/`

The existing root `.htaccess` does not intentionally block this folder. If Hostinger shows a 403 or unexpected redirect, stop and inspect the folder's inherited configuration rather than modifying the production root.

## Auth redirect configuration — staging project only

The isolated Supabase project `ndbqwonnbxhrcgzhnulb` is configured as follows:

- Site URL: `https://einsteinminds.com/r42-staging-app/`
- Additional redirect URLs:
  - `https://einsteinminds.com/r42-staging-app/`
  - `https://einsteinminds.com/r42-staging-app/**`
  - Legacy bridge retained: `https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/r42-auth-callback`

The staging app's sign-up and password-reset flows use the app URL as their redirect destination. Supabase JS in the staging app processes the returned URL session; for recovery links, the app detects `auth=recovery` or `type=recovery` and presents the new-password form.

The staging-only `r42-auth-callback` Edge Function is tracked at `staging/r42-functions/r42-auth-callback/index.ts`. Its active staging deployment redirects legacy email links to the staging app URL. It is deliberately public for GET redirects (`verify_jwt=false`) and does not read, store, or expose credentials.

**Do not use `https://einsteinminds.com/r42-staging-callback/` as the sign-in or password-reset destination.** That is an old static QA/status page; it has no JavaScript and cannot process Supabase auth links. Keep it separate from production.

For password recovery, open the R42 staging app, choose **Forgot password**, request a fresh email for the staging account, and open the newest link. It should return to `/r42-staging-app/` in the same browser tab and display the staging app's set-new-password form. Never share the email link or tokens.

## Important service limitations

Four additional staging-only fixture functions are now deployed and active:

- `platform-api`: signed-in staging account summary/profile/workspace only; free/non-admin entitlement; writes are scoped to the signed-in staging user by RLS.
- `resource-search`: synthetic Mathematics and Science entries only; no live catalogue data.
- `provider-introduction`: fixed fixture metadata only; no external provider fetch.
- `resource-outbound`: reserved `example.org` / `example.com` fixture URLs only; no click tracking.

These are test shims, **not full backend parity or production function copies**. No `paypal-subscriptions` or `paypal-webhook` function is deployed in staging. Staging does not enable admin, contribution, provider-review, live metadata crawling, click analytics, billing or PayPal checkout. No production secrets, service-role keys, provider data or learner records were copied.

This copy can support focused R42 plus limited account and resource-directory UI acceptance only after the Hostinger upload. It is not a complete existing-feature regression pass. Do not interpret intentionally disabled staging billing/admin/provider functions as production defects.

## Verification boundary

The frontend copy was checked for zero occurrences of the production Supabase project ref and zero occurrences of the production publishable key; exactly one staging project URL and exactly one staging publishable key remain. The callback bridge and Auth URL settings were separately verified in the isolated staging project. No production database, production function, production website file, DNS record or production setting was changed.
