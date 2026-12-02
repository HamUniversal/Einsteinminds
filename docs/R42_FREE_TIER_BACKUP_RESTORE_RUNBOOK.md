# Einstein Minds — Free-tier Supabase backup and restore runbook

Status: **live R42 staging logical backup created and successfully restored into the dedicated local R42 rehearsal container** (2026-12-02). No hosted restore has been performed.

## Safety boundaries

- Use this procedure only for the isolated R42 staging project unless a separate release change explicitly authorizes another target.
- Never restore onto the existing production project ref `fxxjainrhtdezyzbqynn` or the existing staging project ref `ndbqwonnbxhrcgzhnulb`. The restore helper hard-blocks both.
- Never put a database password, connection string, access token, service-role key, backup SQL file or learner data into ChatGPT, GitHub, email, tickets or ordinary CI artifacts.
- Only restore into a newly provisioned, empty, disposable Supabase project. Do not rehearse on the existing staging project.
- The helper creates permission-restricted plaintext SQL files. File mode 600/700 is not encryption; keep the backup on an encrypted device and make any off-device copy encrypted.

## What the logical backup covers

The script `scripts/backup-supabase-free-tier.sh` creates:

- `roles.sql`: custom database role definitions emitted by Supabase CLI.
- `schema.sql`: application database schema definitions.
- `data.sql`: application table data.
- `BACKUP_SCOPE.txt`: explicit backup-scope disclosure.
- `SHA256SUMS`: SHA-256 integrity manifest.

The backup helper explicitly allowlists `public,private` for both schema and data exports. This is intentional defense in depth in addition to the CLI-managed-schema filtering behavior. The `roles.sql` output is still a separate role-only export. Review the actual generated file headers and counts; never assume an export matches its scope manifest without checking. Supabase's docs also note that passwords for custom LOGIN roles are not included in role dumps.

A December 2, 2026 live export made by the earlier helper revision unexpectedly contained data COPY sections for `auth` and `storage` despite the then-current scope declaration. That original export is quarantined for this rehearsal and must not be restored as an application-only backup. The corrected helper and tests add the explicit `public,private` allowlist. Generate a fresh backup with the corrected helper, verify its checksum manifest, and verify that its COPY headers contain only `public` and `private` before any restore.

The backup is **not a complete Supabase project backup**. It does not include:

- Supabase-managed Auth schema or `auth.users`.
- Supabase Storage schema, bucket settings or Storage object bytes.
- Edge Function source/configuration or function secrets.
- Project secrets, Auth provider/redirect configuration, project settings, DNS, custom domains or network restrictions.
- Hostinger files, assets, `.htaccess`, deployment configuration or DNS.

These excluded components need separate inventories, secure exports/source control and their own recovery procedures.

## Create the staging logical backup

The current helper is hard-pinned to the isolated staging project ref `ndbqwonnbxhrcgzhnulb`. It refuses a connection string for any other project before creating files or running a dump. On CLI 3.x+, it additionally checks that the checkout is linked to the same staging project.


This operation requires a trusted local workstation with:

- A locally authenticated Supabase CLI.
- Docker Desktop installed and running.
- A standard Supabase Session Pooler connection string for the staging project.
- Access to the repository branch containing the helper.

1. Open a Terminal in the Einstein Minds repository checkout on branch `hardening/r42-backup-mobile-release-checklist`.
2. Sign in to the Supabase CLI locally if necessary. Do not paste CLI access tokens into chat.
3. For CLI 3.x or later, explicitly link this checkout to the **staging** project (the dump helper uses the current `--remote` target flag):

   ```sh
   supabase link --project-ref ndbqwonnbxhrcgzhnulb
   ```

   The helper checks the linked project ref against the project ref in the connection string and refuses a mismatch. CLI 2.x uses the explicit `--db-url` target instead.
4. Run:

   ```sh
   bash scripts/backup-supabase-free-tier.sh
   ```

5. When prompted, paste the staging Session Pooler connection string into the Terminal. Input is hidden. Never paste it into ChatGPT or commit it.
6. The default output folder is `$HOME/Einsteinminds-backups/<UTC timestamp>/`. Record the exact folder path locally. Do not upload that folder to GitHub.
7. Verify the manifest:

   ```sh
   cd "$HOME/Einsteinminds-backups/<UTC timestamp>"
   shasum -a 256 -c SHA256SUMS
   ```

8. Keep the backup on encrypted local storage and create a separate encrypted off-device copy. Preserve the password/key in the approved password manager; it must not be stored beside the backup.

A successful dump and checksum only show that files were created and match their manifest. They do not prove the data can be restored. When restoring, Supabase's CLI reference specifically warns that a new project may have broad default table privileges for `anon` and `authenticated`; the restore helper revokes those before importing the schema.

## Restore into a new disposable project

**This step is not currently available to execute under the connected Free-plan organization**, because no separate restore target/project slot has been authorized. Do not create a paid project or paid add-on without explicit cost approval.

When an isolated empty target is available:

1. Provision a new, disposable Supabase project with a compatible PostgreSQL major version and region. Do not use either protected Einstein Minds project.
2. Obtain the new project's Session Pooler connection string locally.
3. Run:

   ```sh
   BACKUP_DIR="$HOME/Einsteinminds-backups/<UTC timestamp>" \
     bash scripts/restore-supabase-free-tier.sh
   ```

4. Enter the new project's connection string when prompted (hidden input), confirm the displayed project ref, and type `RESTORE-<project-ref>` exactly.
5. The helper verifies all checksums, requires the target public schema to be empty, restores custom roles first, then schema, then data, and prints a summary. It refuses the existing production and staging project refs.
6. Compare the restored application schema and table counts against the recorded source inventory. Verify RLS is enabled on every expected table, policies and grants are present, functions/triggers/indexes/extensions exist, and representative application queries work.
7. Validate Auth and Storage recovery separately; they are not part of these SQL files. Reconfigure Edge Functions, secrets, Auth providers/redirects, project settings and Hostinger assets separately.
8. Keep the restore log and checksums without recording passwords or tokens. Dispose of the test project only after verifying the result and obtaining the appropriate authorization.

The restore helper is fail-closed but not a substitute for a fresh disposable target. A failed restore can leave that target partially restored; discard/recreate the disposable target rather than attempting to use it as a production replacement.


## Restore into the dedicated local Supabase rehearsal container

For an isolated local restore, the same helper supports a separate explicit mode. Run it from inside the PostgreSQL container of the dedicated local project, not from a linked remote checkout:

1. Copy the verified backup files and this restore helper into the dedicated local database container.
2. Use only `postgresql://postgres:postgres@127.0.0.1:5432/postgres` from inside that container.
3. Invoke the helper with `RESTORE_LOCAL_SUPABASE=1` and `RESTORE_TARGET_DATABASE_URL` set to that loopback URL.
4. The helper verifies checksums, enforces the exact loopback host/port/database, verifies the public schema is empty, and requires the confirmation phrase `RESTORE-LOCAL-EINSTEINMINDS-R42`.
5. Do not set `RESTORE_TEST_ALLOW_LOCAL=1` for real staging data; that flag is reserved for synthetic CI fixtures.

This mode does not connect to or modify either hosted project. The calling operator must ensure the helper is executed only inside the Docker container named for the dedicated R42 restore lab. The existing rehearsal container on port 54322 must not be targeted.

## Automated synthetic rehearsal

`scripts/test-postgres-restore-roundtrip.sh` uses two isolated PostgreSQL 17 servers and synthetic fixture rows only. It invokes the same guarded restore helper in loopback-only test mode and checks row equality, role creation, RLS, policy, grants, index, function and trigger behavior.

The workflow `.github/workflows/r42-backup-restore.yml` also runs the mocked Supabase CLI version/target tests. Passing this workflow demonstrates the helper and restore order against synthetic PostgreSQL fixtures. It does **not** constitute a live Supabase staging dump or a hosted restore rehearsal.

## Current staging baseline (read-only, 2026-12-02)

- PostgreSQL 17.12.
- 7 application tables; all 7 have RLS enabled.
- 8 public RLS policies; 3 public functions; 0 public triggers.
- 18 learning-evidence events; 10 assessment sessions; 1 consent event; 1 profile; 1 workspace.
- 1 Auth user; 1 Storage bucket; 0 Storage objects.
- Free-plan organization; no Supabase development branches were available.

This is metadata/count evidence only; no learner row contents are included in this document.


## Post-restore database permission review — OPEN FINDING (2026-12-03)

The isolated local R42 restore was inspected for table grants, RLS, function privileges and schema creation rights.

### Positive observations

- No table grants to `anon` or `PUBLIC` were present in the inspected application schemas.
- `authenticated` had only the observed SELECT access to learning evidence and PayPal subscriptions, and INSERT/SELECT/UPDATE access to profiles and workspaces; the RLS policies were also inspected separately.
- `anon`, `authenticated` and `service_role` had no CREATE privilege on either `public` or `private`.
- The three inspected PL/pgSQL functions are `SECURITY DEFINER`, owned by `postgres`, with pinned search paths (`''` for the two assessment functions and `pg_catalog, private` for quota accounting).
- No explicit `PUBLIC` EXECUTE grant appeared in the inspected function ACL output.

### Open finding: backend functions executable by client roles

The local restore showed EXECUTE grants to both `anon` and `authenticated` on all three `SECURITY DEFINER` functions:

- `public.consume_ask_quota(uuid, date, integer)`
- `public.issue_learning_assessment(uuid, text, uuid, uuid, text, text, text, text, text, text, text, boolean, uuid)`
- `public.complete_learning_assessment(uuid, text, uuid, uuid, text, text)`

The reviewed definitions accept `p_user_id` but do not bind that value to the caller's `auth.uid()`. The quota function increments a caller-supplied user's daily usage record. The assessment functions check session/lock/consent/eligibility state, but the function definitions do not establish that the caller owns the supplied user ID. These controls do not justify exposing the functions directly to anonymous or authenticated PostgREST callers.

### Current R42 application call-site review

In the R42 source branch:

- `supabase/functions/agent/index.ts` validates the incoming bearer token with `supabase.auth.getUser(token)`, then calls `consume_ask_quota` through a server-side Supabase client created with `SUPABASE_SERVICE_ROLE_KEY`.
- No call to `issue_learning_assessment` or `complete_learning_assessment` was found in the checked R42 Edge Function files or the main client `index.html`.

This repository scan supports treating all three RPCs as backend-only for this release. It cannot rule out separately deployed code or an external caller not represented in the checked branch.

### Local-only remediation test — PASS (2026-12-03)

The proposed function privilege correction was applied only to the disposable local R42 restore lab. The SQL completed with three REVOKE/GRANT pairs. A post-change `has_function_privilege` query returned the intended values for every function:

| Function | anon EXECUTE | authenticated EXECUTE | service_role EXECUTE |
|---|---:|---:|---:|
| `complete_learning_assessment` | false | false | true |
| `consume_ask_quota` | false | false | true |
| `issue_learning_assessment` | false | false | true |

Because neither `anon` nor `authenticated` inherits EXECUTE, the check also confirms that there is no effective `PUBLIC` EXECUTE grant for these roles on the inspected functions.

**Scope:** local Docker restore lab only. This was not applied to hosted staging or production. It does not yet prove the deployed staging Agent continues to work with the restricted ACLs. A reviewed migration must be added/applied through the staging-only workflow, followed by a staging Agent quota-call check and negative direct-RPC checks under anon/authenticated roles before the finding can be closed.

### Required remediation before database security sign-off

In a reviewed migration for the intended project, remove client-role execution and retain backend service-role execution for each exact function signature above. The intended privilege shape is:

- `anon`: no EXECUTE.
- `authenticated`: no EXECUTE.
- `PUBLIC`: no EXECUTE.
- `service_role`: EXECUTE.

Illustrative SQL (apply only through the approved staging migration workflow after confirming no separately deployed caller relies on direct client RPC):

```sql
REVOKE EXECUTE ON FUNCTION public.consume_ask_quota(uuid, date, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ask_quota(uuid, date, integer)
  TO service_role;

REVOKE EXECUTE ON FUNCTION public.issue_learning_assessment(
  uuid, text, uuid, uuid, text, text, text, text, text, text, text, boolean, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_learning_assessment(
  uuid, text, uuid, uuid, text, text, text, text, text, text, text, boolean, uuid
) TO service_role;

REVOKE EXECUTE ON FUNCTION public.complete_learning_assessment(
  uuid, text, uuid, uuid, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_learning_assessment(
  uuid, text, uuid, uuid, text, text
) TO service_role;
```

After the migration, verify the function ACLs on the intended staging project and test the Agent Edge Function's quota call with an authenticated staging session. Also test that direct RPC attempts as `anon` and `authenticated` are denied. Do not test these writes on production.

**Status: OPEN — database security review is not complete until this privilege issue is corrected and re-verified.** The above inspection was performed on the dedicated local restore lab. No hosted database privileges were changed. PR #32 remains draft/unmerged; production remains untouched.

## Follow-up: live staging function ACLs and default privileges — 2026-12-03

A read-only query against hosted project ref `ndbqwonnbxhrcgzhnulb` confirmed that the three existing R42 SECURITY DEFINER functions already have direct execution grants only for `postgres` and `service_role`. Effective EXECUTE checks returned false for `anon` and `authenticated`, true for `service_role`. No hosted permissions were changed during this inspection.

A separate read-only inspection of `pg_default_acl` identified the remaining issue: functions created in schema `public` by role `postgres` inherit direct default EXECUTE grants to `anon`, `authenticated` and `service_role`. PostgreSQL's built-in global default also grants EXECUTE to `PUBLIC` unless globally revoked. This leaves future functions exposed even though the three current functions are directly restricted.

The follow-up fix is being tracked separately in [PR #35](https://github.com/HamUniversal/Einsteinminds/pull/35). It:
- Reasserts the current three function ACLs (client roles denied, `service_role` allowed).
- Revokes the global default EXECUTE grant to `PUBLIC` for functions created by `postgres`.
- Revokes the public-schema default EXECUTE grants to `anon`, `authenticated` and `service_role` for functions created by `postgres`.
- Leaves the Supabase-managed `supabase_admin` default ACL unchanged.
- Adds isolated local regression tests for existing function grants and a function created after the migration.

No hosted staging migration has yet been applied. Production remains untouched. PR #35 remains draft pending isolated validation and review.

## Supabase documentation references

- CLI `db dump` and its managed-schema filtering / default-privilege restore note: https://supabase.com/docs/reference/cli/supabase-db-dump
- Current CLI backup and restore guide: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- Platform backup policy and plan availability: https://supabase.com/docs/guides/platform/backups

## Live staging backup and isolated local restore rehearsal — PASS (2026-12-02)

A corrected logical backup was exported from the isolated R42 staging project using the staging-pinned backup helper. The earlier December 2 export that contained managed Auth/Storage data sections remains quarantined and was not restored.

### Corrected backup verification

- Backup timestamp folder: `20261202T155418Z` (local workstation path intentionally omitted).
- SHA-256 verification passed for `roles.sql`, `schema.sql`, `data.sql` and `BACKUP_SCOPE.txt`.
- The schema dump contained the `public` and `private` application schemas and eight table definitions:
  - `private.ask_usage_daily`
  - `public.learning_assessment_sessions`
  - `public.learning_evidence_events`
  - `public.learning_record_consent_events`
  - `public.paypal_subscriptions`
  - `public.profiles`
  - `public.user_entitlements`
  - `public.user_workspaces`
- The data dump contained eight COPY sections, with populated records only in five tables. Its inspected COPY headers were limited to the application `public` schema; there were no Auth or Storage data sections.
- Corrected backup row counts: 10 assessment sessions, 18 learning-evidence events, 1 consent event, 1 profile and 1 workspace (31 populated rows total). The other three tables were empty.

### Local restore execution and validation

The corrected backup was copied into the dedicated local Docker container `supabase_db_Einsteinminds-R42-restore-lab`, mapped to host port 54332. The separate earlier rehearsal container on host port 54322 was left untouched. The actual restore helper was invoked inside the R42 container with the explicit local-only mode and confirmation phrase.

The helper reported **Restore completed**. It restored roles, schema and data in one transaction without a reported SQL error.

Independent post-restore checks confirmed:

| Application table | Restored rows |
|---|---:|
| `public.learning_assessment_sessions` | 10 |
| `public.learning_evidence_events` | 18 |
| `public.learning_record_consent_events` | 1 |
| `public.profiles` | 1 |
| `public.user_workspaces` | 1 |
| `public.paypal_subscriptions` | 0 |
| `public.user_entitlements` | 0 |
| `private.ask_usage_daily` | 0 |
| **Total** | **31** |

All eight application tables had row-level security enabled. Eight policies were present:
- `learning_evidence_events`: SELECT.
- `paypal_subscriptions`: SELECT.
- `profiles`: INSERT, SELECT and UPDATE.
- `user_workspaces`: INSERT, SELECT and UPDATE.

The assessment-session, consent-event, entitlement and private-usage tables had RLS enabled but no explicit policies in this restore. Their intended access path and backend-only requirements must be reviewed before any hosted recovery or release; this rehearsal did not test application authorization behavior.

The local target also reported zero rows in `auth.users`, `auth.identities`, `storage.buckets` and `storage.objects`. This is consistent with the application-only backup scope. It does not restore the source staging Auth user or Storage bucket.

### What this rehearsal proves — and does not prove

**Passed:** a real logical export from hosted R42 staging was checksum-verified and restored into the dedicated isolated local Supabase container; the expected eight application tables, 31 populated rows, RLS flags and eight policies were independently inspected.

**Not tested or claimed:** restore to a hosted Supabase project; login/authentication recovery; Storage bucket configuration or object bytes; Edge Function deployment; secrets and project settings; PayPal provider/webhook operation; Hostinger deployment; mobile acceptance; live user-facing tutor flows; or full production rollback.

The encrypted off-device copy of the corrected backup is a separate outstanding retention requirement and must be confirmed by the operator. Keep both backup folders private; do not upload SQL data to GitHub or CI artifacts. PR #32 remains draft/unmerged. No production project, production deployment or production branch was changed by this rehearsal.

