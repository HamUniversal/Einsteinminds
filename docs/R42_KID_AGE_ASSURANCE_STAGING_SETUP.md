# R42 k-ID age and family assurance — staging setup

**Scope:** staging project `Einsteinminds-R42-Staging` only. This integration does not change the production website, production Supabase project, or production `main` branch.

## What is implemented

- A server-only Supabase Edge Function creates the k-ID end-to-end hosted widget and retrieves the server-authoritative widget and session state.
- The learner or account holder selects the applicable jurisdiction (for example `US-CA` or `GB`). Einstein Minds does not infer legal jurisdiction from IP, locale or timezone.
- Eligibility is not granted from the widget's browser result, a self-entered date of birth, the `ageAssuranceRequired` reporting field, or a reviewer checkbox.
- The backend requires a signed `Challenge.StateChange` event explicitly identifying `CHALLENGE_AGE_GATE_AGE_ASSURANCE` (or `CHALLENGE_SESSION_UPGRADE_BY_AGE_ASSURANCE`) with `PASS`, then independently fetches the k-ID session and requires `status=ACTIVE`.
- For a `DIGITAL_MINOR` learner, the backend additionally requires a signed `CHALLENGE_PARENTAL_CONSENT` event with `PASS`. An adult-role account must receive `LEGAL_ADULT`.
- The backend re-fetches jurisdiction requirements and checks that the policy fingerprint has not changed since the widget was started.
- Provider-derived decisions use a separate audit event (`provider_verified`) with an opaque session-ID hash and no fake human reviewer. Provider revocation clears only provider-derived eligibility, not an independently reviewed decision.
- Optional learning-record consent remains a separate, unchecked learner decision. Eligibility never grants consent.
- k-ID API calls remain server-side. Browser state contains only the hosted widget URL and coarse workflow state.
- Webhook requests are checked against the raw request body using timestamped HMAC-SHA256. Stale signatures are rejected and duplicate deliveries are idempotent.
- The database stores only account UUID, jurisdiction, opaque widget/session/event IDs, a policy fingerprint, coarse age category, workflow status and timestamps. The stored widget URL is private to the service-role table so the account holder can resume the flow after refresh.
- No DOB, identity-document image/number, biometric template, parent email or raw webhook payload is stored.

## Required k-ID product configuration

In k-ID Compliance Studio, create or select the Einstein Minds staging product and obtain its **product-specific test API key** and webhook secret.

Configure the product's **Adaptive Access / product-level age assurance** for every market in which the product must independently verify age. Also configure parental consent and the product's minimum-age/access rules for the intended learners. The API field `ageAssuranceRequired` is only a reporting value; it does not itself start or prove an age check. Einstein Minds therefore requires the separate signed age-assurance challenge PASS event and an ACTIVE session before it grants eligibility.

The function also requires the selected market's `get-requirements` response to show `shouldDisplay=true` and `ageAssuranceRequired=true`. This is a fail-closed product-configuration check, not the verification result. The server verifies the actual challenge outcome separately.

Do not publish a production product configuration from this staging runbook.

## Webhook setup

In the product's webhook settings, set the destination to:

`https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/kid-age-assurance`

Enable these event types:

- `Challenge.StateChange` — the backend handles the age-assurance challenge and parental-consent challenge separately.
- `Session.ChangePermissions` — marks the local session for a fresh server-side read.
- `Session.Delete` — revokes provider-derived eligibility and requires the learner to restart the provider flow.

Turn off the webhook's **Date of birth** field/toggle, and do not enable DOB or numeric-age output in the Get Status or JavaScript result channels. The adapter ignores such fields if unexpectedly present, but the provider product should avoid transmitting them.

**Current revocation boundary:** `Verification.Revoke` provides a verification ID but not a user/session/widget ID, so this release does not claim per-learner automatic mapping for that event. Do not enable standalone age-verification methods outside the configured end-to-end challenge/session flow. Re-checking the session and handling `Session.ChangePermissions` / `Session.Delete` remains part of the integration. A production release must resolve this event-to-session correlation with k-ID before claiming complete verification-revocation lifecycle coverage.

## Browser permission boundary

The existing Hostinger security policy disables camera, microphone and geolocation. This staging integration does not override that policy or grant the iframe camera permission. Configure only age-assurance methods that work without those blocked browser capabilities. Any need to enable camera, payment or credential permissions requires a separate, explicit security-policy decision and testing.

## Supabase staging secrets

Set these through the Supabase project secret manager or CLI; do not put values into GitHub source, HTML, SQL migrations, chat messages or issue comments:

- `KID_API_MODE=test`
- `KID_API_KEY=<the staging product's test API key>`
- `KID_WEBHOOK_SECRET=<the webhook secret for that product>`

Do not use a live API key on the staging deployment. The function fails closed when these secrets are absent.

## Deploy contract

Deploy the `kid-age-assurance` Edge Function to `ndbqwonnbxhrcgzhnulb` with `verify_jwt=false`. This setting is necessary because k-ID's server webhook cannot provide a Supabase user JWT. It does **not** make learner actions public: the function independently verifies the account holder's bearer token with Supabase Auth. The webhook route independently validates k-ID's HMAC and timestamp before processing.

The function URL should remain the exact webhook URL above. Do not add the function or its secrets to the production project until staging acceptance, the jurisdiction policy register, the revocation-correlation issue and the production rollout have been separately approved.

## Staging acceptance

1. Configure only the k-ID test product, test API key and webhook secret.
2. Configure the age-assurance challenge in Adaptive Access and set the Age Assurance Reporting value to Yes for each target market.
3. Configure the age-result channels to omit DOB and numeric age. Do not use methods requiring camera/payment/credential permissions until those permissions have been explicitly reviewed.
4. Open Settings → Data using a signed-in staging account.
5. Select the correct jurisdiction code and start the secure hosted flow.
6. Confirm the signed challenge event is received, the backend fetches an ACTIVE session, and a learner does not pass eligibility before the age-assurance challenge has explicitly passed.
7. For a digital-minor test account, confirm the additional parental-consent PASS is required. For adult-role accounts, confirm only LEGAL_ADULT is accepted.
8. Refresh the page, confirm the hosted flow can resume, and verify no DOB/identity evidence is stored.
9. Confirm no learning-record consent was created automatically and ordinary Ask Einstein tutoring remains available.
10. Test session deletion and permission changes; ensure provider-derived eligibility is revoked or marked for recheck.
11. Keep production disabled until the age-verification revocation correlation and jurisdiction-by-jurisdiction legal/policy review are complete.

## Current boundary

Source changes, schema, automated tests, UI and CI can be prepared automatically. A real provider result cannot be fabricated. Staging API credentials, a published staging product configuration and webhook secret must exist before the hosted flow can start. The connected Supabase tools can deploy functions and migrations, but do not provide a secure project-secret write operation; set the three secrets through Supabase's secret manager. No learner was verified and no learner consent was granted by the code preparation.
