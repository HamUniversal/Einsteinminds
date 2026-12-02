# R42 SECURITY DEFINER function execution hardening

Status: isolated CI validation passed and the ACL migration has been applied and verified on R42 staging only. Production has not been changed.

## Scope

This change is limited to three R42 backend RPC functions in the public schema:

- `public.consume_ask_quota(uuid, date, integer)`
- `public.issue_learning_assessment(uuid, text, uuid, uuid, text, text, text, text, text, text, text, boolean, uuid)`
- `public.complete_learning_assessment(uuid, text, uuid, uuid, text, text)`

All three are `SECURITY DEFINER` functions owned by `postgres`. They accept a caller-supplied user ID and therefore must not be exposed as public or authenticated-client RPC endpoints. The R42 Agent validates the request's bearer token and calls `consume_ask_quota` through a server-side Supabase client created with `SUPABASE_SERVICE_ROLE_KEY`. The checked R42 source does not call the two assessment functions directly from the browser or Agent Edge Function.

## Read-only hosted staging observations (2026-12-03)

The connected hosted project was confirmed as `Einsteinminds-R42-Staging` (PostgreSQL 17.12). Its migration history contains 11 entries, with the latest named `r42_staging_app_rls_grants_hardening`. The source branch does not contain a committed `supabase/migrations/` directory; instead, its release workflow runs `supabase init`, generates timestamped local migrations with `supabase migration new`, and copies the tracked SQL source files into them for an isolated local Supabase test.

A read-only ACL query on the hosted staging project found that the three existing functions already had direct execution access only for `postgres` and `service_role`:

- `anon`: EXECUTE false
- `authenticated`: EXECUTE false
- `service_role`: EXECUTE true
- Stored function ACL: owner `postgres` and `service_role`

However, `pg_default_acl` showed that functions subsequently created by role `postgres` in the `public` schema inherit explicit default EXECUTE grants to `anon`, `authenticated` and `service_role`. PostgreSQL also grants EXECUTE to `PUBLIC` on new functions unless that global default is revoked. Existing direct function ACLs being restricted therefore does not prevent future functions from becoming callable by API roles.

The hosted `supabase_admin` role also has a platform-managed `public` default ACL. This migration deliberately does not modify `supabase_admin` defaults, to avoid changing a Supabase-managed role's global function creation behavior. The audited R42 application functions are owned by `postgres`, and the application migration workflow creates them under that owner.

## Intended permission model

For the three existing functions:

| Role | EXECUTE |
|---|---|
| `PUBLIC` | Denied |
| `anon` | Denied |
| `authenticated` | Denied |
| `service_role` | Allowed |
| `postgres` (owner) | Allowed |

For future functions created by `postgres`:

- Revoke global default EXECUTE from `PUBLIC`.
- Revoke public-schema default EXECUTE from `anon`, `authenticated` and `service_role`.
- Require explicit per-function grants for any intended caller (including `service_role`).

The global `PUBLIC` default must be revoked globally for the creator role. PostgreSQL documents that per-schema default privilege revocations only undo per-schema grants; they cannot remove a global default grant. See the [PostgreSQL 17 ALTER DEFAULT PRIVILEGES documentation](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html).

## Files and automated test

- `supabase/r42/privileged_function_execute_hardening.sql` contains the idempotent migration SQL.
- `scripts/r42-security-definer-acl-fixtures.sql` creates CI-only stub functions with the exact audited signatures. It is applied only to the disposable local Supabase test database.
- `scripts/test-r42-security-definer-acl.sql` verifies that the three RPCs are unavailable to `anon`, `authenticated` and `PUBLIC`, remain executable by `service_role`, and that a new function created after the migration does not inherit API-role or `PUBLIC` EXECUTE.
- `.github/workflows/validate-release.yml` generates timestamped migrations using the repository's existing `supabase migration new` workflow and applies them only to the isolated local Supabase stack.

The regression test does not use hosted credentials, hosted data, or production.

## Hosted staging rollout completed (2026-12-03)

The migration was applied to **R42 staging only**, project ref `ndbqwonnbxhrcgzhnulb`, using the Supabase migration workflow:

- Migration name: `r42_privileged_function_execute_hardening`
- Recorded migration version: `20261202181023`
- Supabase returned success and the migration appears as the 12th staging migration.

Post-migration read-only checks confirmed all three existing functions retain the intended ACL:

| Function | anon | authenticated | service_role |
|---|---:|---:|---:|
| `consume_ask_quota` | denied | denied | allowed |
| `issue_learning_assessment` | denied | denied | allowed |
| `complete_learning_assessment` | denied | denied | allowed |

The PostgreSQL default ACL inspection confirmed:

- Global function EXECUTE default for `PUBLIC` is revoked for functions created by `postgres`.
- The `public` schema no longer gives new postgres-created functions default EXECUTE to `anon`, `authenticated`, or `service_role`; future public functions need explicit per-function grants.
- The existing `storage` schema default grants to `anon`, `authenticated`, and `service_role` remain present. The migration did not alter those schema-specific grants.
- A transaction-scoped probe function created in `public` confirmed the new public-schema defaults and was rolled back. A follow-up query confirmed no probe function remained.

The full isolated GitHub Actions workflow passed on commit `37279412e9c950b9ed327945efd439909f62ea3c`, including the new RPC/default-ACL regression test and the local Auth/JWT/Edge Function/RLS integration test.

Supabase security advisors were rechecked. No new SECURITY DEFINER API-execution finding was returned. Existing unrelated findings remain: RLS-enabled tables with no policies (their API-role table privileges are denied) and disabled leaked-password protection.

No migration, ACL change, or other write was made to production project ref `fxxjainrhtdezyzbqynn`. PR #35 remains draft and unmerged pending review.
