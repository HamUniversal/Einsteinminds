# Einstein Minds R42 staging app — manual Hostinger upload

**Environment: staging only. Never upload this folder over the production root.**

Source: `feature/ask-einstein-r42-learning-intelligence` at `76179f5764c7d6c871d0396c807e59c609ffd953`.

## Contents

- `index.html`: the full single-file Einstein Minds app shell, with the embedded Supabase backend changed to the isolated `Einsteinminds-R42-Staging` project.
- The file title and metadata say R42 STAGING, and search indexing is disabled.
- It contains no production Supabase project ref or production publishable key.
- It uses only the staging project's public publishable key. No service-role or secret key is included.
- It includes a staging-only same-tab session handoff: the existing static callback stores a verified staging session in sessionStorage; opening this app in the same browser tab adopts that session using Supabase JS `auth.setSession`.
- Its app workspace, remember/session preference, parent-managed local cache, and saved-resource cache use separate `r42-staging` browser-storage keys. They do not reuse the production app's local-storage keys.
- The only intentionally shared browser-storage item is the short-lived `r42_staging_auth` same-tab callback handoff. The app consumes and clears this key after `auth.setSession` succeeds.

## Hostinger placement

Create only this new folder:

`public_html/r42-staging-app/`

Upload this branch's `staging/r42-app/index.html` as:

`public_html/r42-staging-app/index.html`

Do not overwrite `public_html/index.html`, the `classic/` folder, `upgrade-preview/`, `r42-staging-callback/`, or any existing production file.

Staging app URL after upload:

`https://einsteinminds.com/r42-staging-app/`

The existing root `.htaccess` does not intentionally block this folder. If Hostinger shows a 403 or unexpected redirect, stop and inspect the folder's inherited configuration rather than modifying the production root.

## Sign-in handoff

1. Open the existing `https://einsteinminds.com/r42-staging-callback/` page and complete the staging-only sign-in as before.
2. Keep the same browser tab open.
3. In that same tab, navigate to `https://einsteinminds.com/r42-staging-app/`. Do not use a new tab or private window.
4. The staging app reads the callback's same-tab session handoff and calls Supabase JS `auth.setSession`.
5. Confirm the app is connected to the staging project before submitting any learner prompt.

If the app does not show an authenticated session, stop. Do not paste tokens into chat or manually edit localStorage.

## Important service limitations

Four additional staging-only fixture functions are now deployed and active:

- `platform-api`: signed-in staging account summary/profile/workspace only; free/non-admin entitlement; writes are scoped to the signed-in staging user by RLS.
- `resource-search`: synthetic Mathematics and Science entries only; no live catalogue data.
- `provider-introduction`: fixed fixture metadata only; no external provider fetch.
- `resource-outbound`: reserved `example.org` / `example.com` fixture links only; no click tracking.

These are test shims, **not full backend parity or production function copies**. No `paypal-subscriptions` or `paypal-webhook` function is deployed in staging. Staging does not enable admin, contribution, provider-review, live metadata crawling, click analytics, billing or PayPal checkout. No production secrets, service-role keys, provider data or learner records were copied.

This copy can support focused R42 plus limited account and resource-directory UI acceptance only after the Hostinger upload. It is not a complete existing-feature regression pass. Do not interpret intentionally disabled staging billing/admin/provider functions as production defects.

## Verification boundary

The frontend copy was checked for zero occurrences of the production Supabase project ref and zero occurrences of the production publishable key; exactly one staging project URL and exactly one staging publishable key remain. This is a source-level check, not a browser test. No live database, production function, production file, DNS record or production setting was changed by creating this staging copy.
