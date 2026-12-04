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

The applied staging migrations are recorded at the matching Supabase versions: migrations/20261202085929_r42_staging_app_profile_workspace_support.sql creates public.profiles and public.user_workspaces with RLS and owner-scoped policies; migrations/20261202090022_r42_staging_app_rls_grants_hardening.sql clears inherited default grants, then allows authenticated SELECT/INSERT/UPDATE only. The verified grant inventory contains no browser DELETE, TRUNCATE, REFERENCES, or other table privilege.

## Explicit limitations

This allows focused mobile acceptance of authentication, account summary, profile/workspace persistence, resource search/detail, and safe outbound navigation. It is not production backend parity. Staging intentionally has no admin mode, contribution workflow, live provider directory, actual provider metadata crawler, click analytics, paid entitlement, or payment flow. Those need separate design and synthetic-data migrations before test coverage can claim parity.

Every function checks SUPABASE_URL against the staging project and fails closed if deployed elsewhere. Keep this branch and project separate from production.
