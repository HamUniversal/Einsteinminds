# RLS no-policy lint triage — 15 December 2026

## Outcome

A read-only catalog and privilege audit was performed on the production Einstein Minds project and the isolated R42 staging project to determine whether the Supabase `rls_enabled_no_policy` notices represented an exposed-table risk.

For every table in the focused scope below:

- Row Level Security is enabled.
- No RLS policy is defined.
- The `anon` and `authenticated` roles have no direct `SELECT`, `INSERT`, `UPDATE`, or `DELETE` table privilege.
- Private-schema tables additionally deny schema `USAGE` to both roles.
- No database changes were made during this audit.

The notices are therefore expected for these backend-only tables. Adding permissive client policies to silence the linter would weaken the current service-only boundary and is not recommended.

## Production

Project reference: `fxxjainrhtdezyzbqynn`

| Schema | Tables |
|---|---|
| `private` | `ask_usage_daily` |
| `public` | `provider_directory_submissions`, `resource_contribution_audit`, `resource_contribution_items`, `resource_contribution_submissions`, `user_entitlements` |

All six tables have RLS enabled, zero policies, and no direct table privileges for `anon` or `authenticated`. The private `ask_usage_daily` schema also denies both roles `USAGE`.

## R42 staging

Project reference: `ndbqwonnbxhrcgzhnulb`

| Schema | Tables |
|---|---|
| `private` | `ask_usage_daily`, `learner_relationships`, `learning_principal_refs`, `tenant_authority_events`, `tenant_authority_operators`, `tenant_hierarchy_links`, `tenant_registry`, `tenant_role_grants` |
| `public` | `learning_assessment_sessions`, `learning_record_consent_events`, `learning_record_eligibility_events`, `provider_directory_submissions`, `resource_contribution_audit`, `resource_contribution_items`, `resource_contribution_submissions`, `user_entitlements` |

All sixteen tables have RLS enabled, zero policies, and no direct table privileges for `anon` or `authenticated`. Each listed private table also denies both roles schema `USAGE`.

## Privileged access notes

The inspected `service_role` privileges align with backend-owned access. Notably, `private.ask_usage_daily` has no `DELETE` grant in either project. Staging `private.tenant_authority_events` has `SELECT` and `INSERT`, but no `UPDATE` or `DELETE`, preserving its append-only behavior.

These observations do not replace verification of each Edge Function's authorization checks. They confirm that the linter's no-policy notices do not grant direct client access.

## Performance notices

The Supabase issue inventory also reports unindexed foreign keys and unused indexes. These are informational performance findings, not proof of an exploitable access path. No index was added or removed: changes should be based on representative production query plans and workload evidence, not low-usage staging counters.

## Verification method

Read-only SQL inspected `pg_class.relrowsecurity`, `pg_policies`, `has_schema_privilege`, and `has_table_privilege` for the listed roles and tables in both projects. Supabase reported security, performance, and health check coverage as complete for both projects.

**Disposition:** retain RLS, preserve the service-only ACLs, and do not add direct client policies merely to clear the informational linter notice.
