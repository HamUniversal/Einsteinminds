# R42 k-ID age and family assurance — staging setup

**Scope:** staging project `Einsteinminds-R42-Staging` only. This integration does not change the production website, production Supabase project, or production `main` branch.

## What is implemented

- A server-only Supabase Edge Function creates the k-ID end-to-end hosted widget and checks the authoritative widget/session result.
- The hosted flow receives a jurisdiction selected by the account holder; Einstein Minds does not infer a legal jurisdiction from IP, locale, or timezone.
- k-ID API calls stay server-side. The browser receives only the hosted widget URL and coarse workflow state.
- Webhook requests are checked against the raw request body using timestamped HMAC-SHA256. Stale signatures are rejected and duplicate event deliveries are idempotently recorded.
- The staging database stores only the account UUID, jurisdiction, opaque provider widget/session/event UUIDs, coarse age category, workflow states and timestamps. The stored widget URL is private to the service-role table so the account holder can resume the flow after refresh.
- No DOB, identity-document image/number, biometric template, parent email or raw webhook payload is stored.
- Provider verification is separate from Einstein Minds' optional learning-record consent. A completed provider flow does **not** enable learning-record collection.

## Required k-ID product configuration

In k-ID Compliance Studio, create or select the Einstein Minds staging product and obtain its **product-specific test API key** and webhook secret. Configure the product's age gate, jurisdiction rules and any parental-consent challenge for the product's real intended audience and data uses. Do not publish a production product configuration from this staging runbook.

In the product's webhook settings, set the destination to:

`https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/kid-age-assurance`

Enable the event types this adapter handles:

- `Challenge.StateChange` — only `CHALLENGE_PARENTAL_CONSENT` changes the parent-challenge state.
- `Session.ChangePermissions` — forces the next account status check to refresh the session.
- `Session.Delete` — revokes the local cached provider session state.

Turn off the provider webhook's **Date of birth** field/toggle. The adapter never persists DOB, but the product should avoid sending unnecessary DOB fields in the first place.

## Supabase staging secrets

Set these through the Supabase project secret manager or CLI; do not put values into GitHub source, HTML, SQL migrations, chat messages or issue comments:

- `KID_API_MODE=test`
- `KID_API_KEY=<the staging product's test API key>`
- `KID_WEBHOOK_SECRET=<the webhook secret for that product>`

Do not use a live API key on the staging deployment. The function fails closed when these secrets are absent.

## Deploy contract

Deploy the `kid-age-assurance` Edge Function to `ndbqwonnbxhrcgzhnulb` with `verify_jwt=false`. This setting is required because the k-ID server webhook cannot provide a Supabase user JWT. It does **not** make the learner actions public: the function independently validates the caller's Supabase bearer token with `auth.getUser`; the webhook route independently validates the k-ID HMAC and timestamp before processing.

The function URL should remain the exact webhook URL above. Do not add the function to the production project until the staging product, configuration, policy register and acceptance tests have been completed.

## Staging acceptance

1. Configure only the test product, API key and webhook secret.
2. Open Settings → Data using a signed-in staging account.
3. Select the correct legal jurisdiction code (for example `US-CA` or `GB`) and start the secure age/family flow.
4. Complete only the methods enabled in the test product. Check that the widget survives a page refresh and that `Check status` reads a server-confirmed result.
5. Exercise parent-consent approve/deny, widget expiry, deleted sessions and permission-change events with k-ID's test tools.
6. Confirm that the database contains coarse age state and opaque IDs only, that no learning-record consent was created automatically, and that ordinary Ask Einstein tutoring remains available.
7. Only after successful test acceptance should an owner separately approve jurisdiction-by-jurisdiction policy settings, notice language, retention and production rollout.

## Current boundary

The code, schema, test helpers, UI and CI can be prepared automatically. A real provider result cannot be fabricated. Staging API credentials, product configuration and webhook secret must exist before the hosted flow will start. The current assistant-connected Supabase tool can deploy Edge Functions and migrations but does not expose a secure project-secret write operation; use the Supabase secret manager for those three values. No account has been approved and no learner consent has been granted by this integration.
