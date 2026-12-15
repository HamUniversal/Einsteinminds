# Production platform-api source baseline — 15 December 2026

## Purpose

Track the exact source currently deployed to the production Einsteinminds Supabase project. This closes a repository-source gap for the authenticated workspace summary and save API used by the live application.

## Captured production snapshot

| Field | Value |
|---|---|
| Supabase project | `fxxjainrhtdezyzbqynn` (Einsteinminds production) |
| Edge Function | `platform-api` |
| Active version | `24` |
| Gateway JWT verification | `false` |
| Source file | `supabase/functions/platform-api/index.ts` |
| Deployed source SHA-256 | `b38a00dafbd36312fcacc869c37870f18f4c29c867399c9b84d1aad7a47c0a73` |

The source file in this change was retrieved directly from the active production deployment. The deployment hash above is the hash reported by Supabase for that captured version.

## Authentication and workspace ownership

The gateway setting `verify_jwt=false` is not treated as proof that requests are authenticated. The function's handler extracts the bearer token, verifies it with Supabase Auth `auth.getUser(token)`, and only then constructs the service-role client. Workspace reads and writes derive `user_id` from that verified Auth user; the request body does not choose the workspace owner.

The `workspace_save` action validates that the state is a JSON object within the function's size bound and upserts it using the verified user's ID. The `summary` action reads the workspace using the same verified user ID.

## Release boundary

- This is a source-baseline change only.
- It does not deploy or replace the production Edge Function.
- It does not change Supabase schema, data, RLS policies, environment variables or secrets.
- It does not change frontend behavior or the Hostinger deployment.
- CI adds a Deno type-check for the captured source so future edits are validated before release.

Any future behavior change to this API requires a separate reviewed change and an explicit deployment step.
