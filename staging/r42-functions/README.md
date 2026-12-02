# R42 isolated staging backend services

This directory contains staging-only function sources. The project URL is hard-coded into each function as a fail-closed guard:

- https://ndbqwonnbxhrcgzhnulb.supabase.co (project ref ndbqwonnbxhrcgzhnulb)

Do not deploy these sources to production. The user-facing staging app at /r42-staging-app/ calls these functions on the isolated staging project only.

## Scope

| Function | JWT gateway | Staging behavior |
|---|---:|---|
| platform-api | Off; validates the user's token inside the handler | Supports summary, profile_save, and workspace_save. Uses a publishable/legacy anon key and a user-scoped client under RLS. No service-role key, admin entitlement, paid plan, billing lookup, contributions, or provider-review writes. |
| resource-search | Off | Returns two clearly synthetic fixture entries for UI/mobile testing. No production catalogue, database query, or external provider call. |
| provider-introduction | On | Returns fixed synthetic metadata for the two fixture IDs. No outbound HTTP request and no database cache write. |
| resource-outbound | Off | Returns only example.org / example.com reserved example-domain URLs. No click tracking or database write. |

The paypal-subscriptions and paypal-webhook production functions are intentionally not present in staging. Do not copy live or production PayPal credentials, webhook configuration, provider credentials, service-role values, or learner data into staging.

## Staging-only schema

The migrations create only public.profiles and public.user_workspaces in the isolated staging database. Both tables have RLS enabled. A follow-up hardening migration explicitly clears inherited default grants before allowing authenticated SELECT/INSERT/UPDATE only; row policies restrict each operation to the row matching auth.uid(). No browser DELETE, TRUNCATE, or privileged table grant is retained.

## Explicit limitations

This allows focused mobile acceptance of authentication, account summary, profile/workspace persistence, resource search/detail, and safe outbound navigation. It is not production backend parity. Staging intentionally has no admin mode, contribution workflow, live provider directory, actual provider metadata crawler, click analytics, paid entitlement, or payment flow. Those need separate design and synthetic-data migrations before test coverage can claim parity.

Every function checks SUPABASE_URL against the staging project and fails closed if deployed elsewhere. Keep this branch and project separate from production.
