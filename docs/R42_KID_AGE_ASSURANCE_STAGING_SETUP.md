# R42 k-ID age and family assurance — staging setup

**Scope:** the isolated `Einsteinminds-R42-Staging` project and R42 staging-preview branch only. Production `main`, production Supabase and `einsteinminds.com` are not in scope.

## What the integration does

- Uses k-ID's server-side end-to-end widget to complete the configured age-gate, Adaptive Access, VPC and other published product steps.
- Keeps the k-ID API key server-side. The learner browser receives only the provider-hosted URL and coarse workflow status.
- Confirms the widget result from the server, then independently fetches the k-ID session and requires `status=ACTIVE`.
- For learner accounts with `DIGITAL_MINOR` status, requires a signed `CHALLENGE_PARENTAL_CONSENT` PASS before eligibility is granted. Other learner age categories may qualify through the completed provider session, subject to the published jurisdiction rules.
- For adult-role accounts, requires `LEGAL_ADULT` status **and** an independently passed Adaptive Access age-assurance challenge with its session `ageVerification.verificationId`. A self-declared adult age is not enough.
- Stores the opaque `ageVerification.verificationId` on its owning session so a signed `Verification.Revoke` can be mapped to the learner. Early revocations are retained and checked before any later eligibility activation.
- Records the evidence method accurately: `independent_age_assurance`, `k_id_vpc_age_gate`, or `k_id_age_gate_session`. A learner's trusted-adult VPC path is not mislabeled as adult age verification.
- Does not infer a challenge from the `ageAssuranceRequired` field. k-ID documents this as a reporting value that neither starts nor predicts an age-assurance challenge. The adapter records it as reporting metadata only.
- Uses the signed challenge result and server-side session state. DOM messages and browser redirect values never grant eligibility.
- Persists only the account UUID, jurisdiction, opaque widget/session/challenge/verification UUIDs, a fingerprint of the jurisdiction's age-gate requirements, coarse age category, workflow state and timestamps.
- Hashes the opaque provider proof reference in the eligibility audit. No DOB, numeric age, identity document, biometric template, parent email or raw webhook payload is stored.
- Keeps provider eligibility distinct from reviewer-origin eligibility. A provider revocation clears only a provider-origin decision.
- Keeps optional learning-record consent separate and unchecked. Eligibility never enables longitudinal learning-record collection.

## k-ID product configuration

In k-ID Compliance Studio, create or select the Einstein Minds **staging** product and obtain its product-specific **test API key**.

For each intended market, configure the product's age gate and Adaptive Access rules, including:
- Product-level age assurance for the users who must prove legal-adult status at entry.
- The market's minimum access age and digital-consent age.
- Verifiable parental consent for users who cannot independently consent to the relevant data processing.
- Age-result output with DOB, numeric age and age-band/category fields turned off unless a separately approved purpose requires them.

For new products, do not assume Adaptive Access product-level rules are enabled. Explicitly configure and **Push to Test** the selected rules. k-ID's E2E widget follows the product rules; the app does not hard-code which age assurance methods apply in a jurisdiction.

The function reads `/age-gate/get-requirements` to confirm an age gate should be shown and to fingerprint the published jurisdiction rules. The `ageAssuranceRequired` value is retained only as reporting metadata; the actual age challenge is proven by a signed `Challenge.StateChange` event with the correct challenge type and PASS, followed by an ACTIVE session fetch.

## Webhook setup

In Compliance Studio → Developer Settings for this product, set the webhook URL to:

`https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/kid-age-assurance`

Enable these event types:
- `Challenge.StateChange` — captures age-assurance and parental-consent outcomes separately.
- `Session.ChangePermissions` — marks the session for a fresh server-side read.
- `Session.Delete` — marks the session revoked and clears provider-derived eligibility.
- `Verification.Revoke` — maps revoked verification UUIDs to their stored k-ID session and revokes provider-derived eligibility. If the revocation arrives before the session mapping, it is queued in a service-only table and enforced when the session result is later processed.

Configure the webhook signature secret for this product. Turn off **Date of birth**, **Age**, and **Age category** in the Webhooks age-result channel. The adapter ignores age/identity payload fields and stores only opaque identifiers and coarse session state; the product should avoid sending unnecessary age information in the first place.

k-ID retries webhook delivery at most twice after the initial attempt. The handler verifies the timestamped HMAC-SHA256 signature against the raw body and is idempotent for repeated events.

## Browser permissions

The existing security headers disable camera, microphone and geolocation. This integration does not override them or grant camera/payment/WebAuthn capabilities to the iframe. Configure age-assurance methods that work with the currently permitted browser capabilities. If the selected product method requires camera, payment or credential permissions, it must remain unavailable until a separate security-policy decision explicitly authorizes the minimum required permission and it has been tested.

## Supabase staging secrets

Set these using the Supabase staging project's Edge Function Secrets manager:

- `KID_API_MODE=test`
- `KID_API_KEY=<the staging product test API key>`
- `KID_WEBHOOK_SECRET=<the staging product webhook signing secret>`

Never store these values in GitHub source, SQL migrations, client HTML, chat messages, issue comments or public logs. Test mode calls the k-ID test API host. Do not use a live key on staging.

The Supabase CLI also supports `supabase secrets set`, but the connected Supabase tool integration available here does not expose a secure secret-write operation. The function fails closed until all three values exist.

## Function deployment contract

The staging function URL is:

`https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/kid-age-assurance`

It is deployed with `verify_jwt=false` because the provider cannot send a Supabase user JWT on webhook requests. Learner actions still independently validate the Supabase bearer token using `auth.getUser`. Webhook actions independently validate the k-ID HMAC and timestamp before processing.

## Staging acceptance

1. Configure only the k-ID test product and test API key; publish the relevant age-gate, Adaptive Access and VPC rules to Test.
2. Add the staging API key and webhook secret through Supabase Edge Function Secrets.
3. Open Settings → Data with a confirmed-email staging learner account and select the correct jurisdiction code.
4. Start the provider-hosted flow and complete the methods that are configured and permitted by the browser security policy.
5. Confirm that the E2E widget reports PASS and the server confirms an ACTIVE session. The UI must not treat the browser's redirect or DOM message as an approval.
6. Test a DIGITAL_MINOR account: the provider must complete the configured trusted-adult VPC flow, and the signed parental-consent PASS must arrive before eligibility is activated.
7. Test a DIGITAL_YOUTH learner: eligibility can be activated only after a server-confirmed ACTIVE session and the configured market rules complete.
8. Test an adult-role account: a LEGAL_ADULT session alone is not enough; the signed age-assurance challenge PASS and session `ageVerification.verificationId` must exist.
9. Test `Verification.Revoke`: send a revocation for a recorded verification ID. The mapped learner must lose provider-derived eligibility and the session must require refresh. Also test out-of-order delivery by sending the revocation before the session mapping is saved; later processing must detect the pending revocation and must not activate eligibility.
10. Test `Session.Delete`: the mapped learner must lose provider-derived eligibility and must restart the age gate.
11. Confirm that no DOB, age number, ID evidence, biometric, parent email or raw webhook payload is present in Einstein Minds' database or logs.
12. Confirm that eligibility alone did not create or grant a learning-record consent event, and that ordinary Ask Einstein tutoring remains available independently.

## Release gates

- No real k-ID provider result has been processed by this code preparation. CI fixtures are synthetic.
- A real staging product, published market policy, API key and webhook secret are needed before the hosted flow can start.
- k-ID must confirm the selected method configuration is suitable for each target market and that the webhook/result settings are published.
- The current browser permission policy is intentionally unchanged; methods needing additional capabilities remain blocked until separately approved.
- Production release requires explicit acceptance of the market policy, the age-assurance and VPC methods, data notices/retention, webhook revocation tests, and the production rollout boundary.
