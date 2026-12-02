# Einstein Minds R42 staging app — manual Hostinger upload

**Environment: staging only. Never upload this folder over the production root.**

Source: `feature/ask-einstein-r42-learning-intelligence` at `76179f5764c7d6c871d0396c807e59c609ffd953`.

## Contents

- `index.html`: the full single-file Einstein Minds app shell, with the embedded Supabase backend changed to the isolated `Einsteinminds-R42-Staging` project.
- The file title and metadata say R42 STAGING, and search indexing is disabled.
- It contains no production Supabase project ref or production publishable key.
- It uses only the staging project's public publishable key. No service-role or secret key is included.
- It includes a staging-only same-tab session handoff: the existing static callback stores a verified staging session in sessionStorage; opening this app in the same browser tab adopts that session using Supabase JS `auth.setSession`.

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

This isolated Supabase staging project currently contains the R42 Agent and learning-record functions plus the callback shell. The full app also uses other backend functions that are not currently deployed in staging, including `platform-api`, `resource-search`, `provider-introduction`, `resource-outbound`, and `paypal-subscriptions`.

Therefore this copy is a **staging shell for focused R42/mobile UI acceptance**, not full backend parity or production regression acceptance. Those secondary features may show unavailable/error states. Do not use its PayPal, provider, billing, resource-directory or production account workflows. Do not interpret those unavailable endpoints as a defect in production.

Before declaring complete mobile acceptance, either:
- safely deploy the required non-R42 functions and necessary non-production configuration/data to staging after a dependency/secret review, or
- explicitly scope this acceptance to Ask Einstein and R42 only, with separate existing-feature regression testing against the release candidate.

## Verification boundary

The frontend copy was checked for zero occurrences of the production Supabase project ref and zero occurrences of the production publishable key; exactly one staging project URL and exactly one staging publishable key remain. This is a source-level check, not a browser test. No live database, production function, production file, DNS record or production setting was changed by creating this staging copy.
