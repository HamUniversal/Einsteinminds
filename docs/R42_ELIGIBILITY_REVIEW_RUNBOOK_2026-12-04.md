# R42 staging: trusted learner eligibility review

**Scope:** isolated staging workflow only. This document does not authorize production activation or a legal conclusion about any user's age.

## What the workflow does

1. A signed-in account with a confirmed email and the existing minimum-age attestation may request an eligibility review.
2. The request records only the user ID, declared account path, policy version, request event and timestamp. It does not request a date of birth or an identity-document upload.
3. A reviewer is authorized only by trusted Supabase `app_metadata` (admin role/`is_admin`) or a verified address in the server-side `ELIGIBILITY_REVIEWER_EMAILS` / `ADMIN_EMAILS` allowlist. User-editable `user_metadata` is never an admin claim.
4. The reviewer queue is available only through the authenticated Edge Function. The browser has no direct access to the audit table.
5. Approval requires a reviewer confirmation, the applicable jurisdiction-policy reference, an independent age-assurance method, and an opaque provider transaction reference. Only the SHA-256 hash of that reference is stored.
6. The server then writes the trusted eligibility claims to Auth `app_metadata`. A separate learning-record consent action remains mandatory and unchecked.
7. Rejection and revocation block eligibility. Parent-managed/supervised child accounts are excluded; this does not implement guardian consent.

## Reviewer procedure

Do not approve a request merely because the learner checked the signup age box, entered a role, or requested access.

Before selecting **Verify eligibility**, the reviewer must:

- Use an independent age-assurance provider that Einstein Minds has approved for the relevant market and use case.
- Confirm the provider's result establishes that the account holder meets the minimum age requirement applicable to the account's jurisdiction and independent-account path.
- Identify the approved jurisdiction policy in the organization's separately controlled policy register. Enter its stable reference exactly.
- Enter only the provider's opaque transaction/reference ID. Do not enter a person's name, date of birth, government ID number, address, document image, selfie, biometric template, or other raw identity evidence.

If no provider has been selected/approved or no reviewed policy entry exists for the person's jurisdiction, **do not approve**. Keep the optional record unavailable and ordinary tutoring usable.

The reviewer interface records an administrative decision; it is not itself an age-assurance provider and does not independently validate the provider's evidence. A reviewer must not use an unverified or guessed policy reference.

## Data handling

- Eligibility events are in `public.learning_record_eligibility_events`, with RLS enabled and no client policies.
- Browser roles have no table grants. The server service role has SELECT/INSERT only; UPDATE/DELETE/TRUNCATE are revoked.
- The audit stores event type, account path, policy version, opaque-reference hash, reviewer user ID and timestamp.
- No dates of birth, document images or provider reference values are stored.
- Eligibility never implies purpose consent. Granting consent remains a separate learner action.
- Revoking eligibility sets the server-controlled block and removes the trusted verification claims.

## Staging and release gates

- This workflow is deployed/tested only against `Einsteinminds-R42-Staging` (`ndbqwonnbxhrcgzhnulb`).
- CI uses synthetic users and a fake provider-reference fixture. That proves the code path, not real-world identity or age verification.
- No age-assurance provider, jurisdiction policy register, guardian verification flow, retention policy approval, or production legal review is configured by this change.
- Production Auth metadata, database tables, Edge Functions, Hostinger files, and `einsteinminds.com` are not changed.
- Do not enable the workflow for production until the provider and jurisdiction policy register are selected, vendor/privacy/security review is complete, and an appropriate notice and retention policy are approved.
