# Account Export Postgres Source Map v1

**Status:** Source-only mapping and one-statement account snapshot RPC, with synthetic schema/row tests. The preview adapter is not deployed.  
**Observed schema:** 14 December 2026, production project schema metadata only.  
**Parent:** account-export orchestration contract v1.  
**Schema snapshot:** governance/account-export-postgres-schema-snapshot-v1.json.

## Why this contract exists

The earlier orchestration contract used normalized JavaScript owner fields. The production Postgres schema uses physical snake_case columns, and not every row has a direct account-owner column. This source map closes that naming and relationship gap without connecting an adapter to customer data.

The snapshot contains only table names, column names, and primary-key metadata returned by a read-only schema listing. No production row values were read. The mapping module performs no database or network I/O.

## Exact production mappings

The server-side adapter must use supabase/functions/_shared/account-export-postgres-source-map.mjs to obtain the table, selected columns, physical owner filter, normalized output fields, and stable key order.

| Logical source | Physical table | Required server-derived filter |
|---|---|---|
| Profile | public.profiles | id = verifiedAuthUser.id |
| Cloud workspace | public.user_workspaces | user_id = verifiedAuthUser.id |
| Ask usage | private.ask_usage_daily | user_id = verifiedAuthUser.id |
| Entitlements | public.user_entitlements | user_id = verifiedAuthUser.id |
| PayPal subscription metadata | public.paypal_subscriptions | user_id = verifiedAuthUser.id |
| Institutional access request | public.institutional_access_requests | user_id = verifiedAuthUser.id |
| Provider application | public.provider_directory_submissions | owner_id = verifiedAuthUser.id |
| Resource contribution submissions | public.resource_contribution_submissions | contributor_id = verifiedAuthUser.id |
| Resource contribution items | public.resource_contribution_items | submission_id IN (IDs from the owner's filtered submissions) |
| Resource contribution audit | public.resource_contribution_audit | submission_id IN (IDs from the owner's filtered submissions) |

### Contribution-child isolation

The production resource_contribution_items and resource_contribution_audit tables do not have a contributor_id column. The adapter must not invent one or attempt an owner filter against a nonexistent column. It must first complete the owner-filtered submission read, then query each child table by the verified set of those submission IDs. When the owner has no submissions, return an empty child result without issuing an unfiltered query. Returned child rows are checked again against the allowed submission-ID set.

The orchestration contract now represents these child reads with ownerField: null plus relatedSubmissionIds; the source map translates that into the physical submission_id IN (...) predicate. This is an explicit parent relationship, not a direct owner column.

## Third-party identity minimization

These physical columns exist but are deliberately excluded from the select/projection allowlist:

- user_entitlements.created_by — administrator/creator Auth reference.
- provider_directory_submissions.reviewed_by — reviewer Auth reference.
- resource_contribution_submissions.reviewed_by — reviewer Auth reference.
- resource_contribution_audit.actor_id — audit actor Auth reference.
- resource_contribution_audit.note — free-form review/audit text that may contain third-party identifying content.

Contribution item rows have a composite primary key (submission_id, resource_id, category_id). The projector derives a deterministic item key from these three fields so pagination duplicate checks do not collapse distinct items sharing one submission.

Other fields are explicitly projected from the observed schema. The projector never spreads a raw database row; unexpected columns such as secret sentinels are dropped. Nested owner-submitted contribution records remain subject to the existing export-core secret and third-party-field sanitizer.

## Query and pagination requirements

For direct-owner sources, the adapter must apply the physical owner predicate on every page (for example, .eq(spec.ownerColumn, ownerSubject)) and retain RLS as defense in depth. For contribution children, it must use .in(spec.relatedSubmissionColumn, relatedSubmissionIds); an empty ID list must resolve to an empty result, never an unfiltered table read. Apply the stable orderBy columns in the map before translating the orchestration cursor into a page/range. For Ask usage, use only the exact mapped RPC name and pass p_user_id from verified Auth plus the bounded offset/limit; never substitute a generic RPC name from request input. The required source columns and stable ordering keys are checked against the committed schema snapshot.

Supabase's current JavaScript query documentation shows owner filtering with .eq(), selected-column queries, ordering, and limits; see https://supabase.com/docs/guides/api/sql-to-api. The ten mapped collections are returned by public.account_export_snapshot_v1 in one call. The function is SECURITY INVOKER and STABLE, uses the verified UUID for every owner predicate, selects only mapped physical columns, scopes contribution children through owner-filtered parent submission IDs, and reads private.ask_usage_daily without exposing the private schema. EXECUTE is revoked from PUBLIC, anon and authenticated and granted only to service_role. Each collection is capped at 5,000 rows; overflow aborts the whole snapshot.

PostgreSQL documents that SELECT commands inside a STABLE function use the MVCC snapshot established at the start of the calling query, so the function sees a fixed database view across its reads. See https://www.postgresql.org/docs/17/xfunc-volatility.html. The Edge Function invokes this RPC once after server-side Auth verification and pages the returned arrays in memory. This is a source-only migration and isolated-test fixture; it has not been applied to hosted staging or production. Device-local and unsaved in-memory state are still missing, so archive receipts remain incomplete.

## Synthetic acceptance

scripts/test-account-export-postgres-source-map.mjs verifies that:

1. Every mapped table and selected column exists in the read-only production schema snapshot.
2. Every direct-owner filter uses the exact observed physical owner column.
3. Pagination order matches the table primary key (including the three-column item key).
4. Contribution child rows are scoped only through the authenticated owner's submission IDs.
5. Foreign submission IDs cause the entire child projection to fail closed.
6. Third-party created_by, reviewed_by, actor_id, and free-form audit notes are not selected or projected.
7. The projection is allowlist-based and does not forward extra database columns.
8. All server-source rows are supplied by one cached STABLE-function RPC; all in-memory pages reuse that snapshot.
9. Browser roles cannot execute the RPC or directly access private.ask_usage_daily.

## Release boundary

This increment adds a source-tracked STABLE snapshot RPC, disposable local fixture tables, synthetic integration tests and a one-call in-memory adapter to the prior source map. The hosted database is unchanged: no staging or production migration was run, no secret or feature flag changed, no Edge Function was deployed, and no learner rows were read or modified.

The isolated R42 staging catalog currently contains only four of the nine mapped public tables. The five absent tables are institutional_access_requests, provider_directory_submissions, resource_contribution_submissions, resource_contribution_items and resource_contribution_audit. Do not apply the production-mapped snapshot RPC to that staging project until those source tables are provisioned and verified. CI uses disposable local fixtures for the missing tables; it does not change hosted staging.

Account-wide export remains unavailable until the approved hosted rollout, current-device handoff, unsaved-state reconciliation, privacy/lifecycle approvals, retention gates and full integration tests are complete.

## R42 staging dependency audit — 14 December 2026

A second read-only catalog inspection of isolated project `ndbqwonnbxhrcgzhnulb` confirmed that its public schema has eleven application tables. Of the nine mapped public account-export sources, only four exist in staging: profiles, user_workspaces, user_entitlements and paypal_subscriptions. The other five named above are absent.

The same inspection found that staging also lacks `public.resources` and `public.resource_categories`. Both are referenced by the production foreign keys on `public.resource_contribution_items`. Therefore, creating only the five absent export-source tables in hosted staging would not reproduce the production schema and would fail when those child-table constraints are added. Do not create placeholder catalogue tables, omit the foreign keys, or weaken the production delete actions to make the preview run.

The production catalog metadata for these five source tables was checked without reading row values. All five have RLS enabled. Production access rules are materially different by table:

- `institutional_access_requests` grants authenticated users only SELECT and INSERT. Its SELECT policy requires `auth.uid() = user_id`; its INSERT policy requires the same owner check and `consent_to_contact = true`. It has no authenticated UPDATE or DELETE grant.
- `provider_directory_submissions`, `resource_contribution_submissions`, `resource_contribution_items` and `resource_contribution_audit` have no browser-role policies or grants. Keep them unavailable to anon/authenticated; the server-side snapshot's narrow service-role path is separate from the Data API.
- The provider owner and contribution submitter references cascade on Auth-user deletion; reviewer/actor references use SET NULL. Contribution items cascade with their parent submission and the referenced resource/category. Contribution audit rows use SET NULL for their parent submission and actor references.

The exact production table definitions also contain validated CHECK constraints and non-primary indexes. Those constraints, indexes, grants, policies and foreign-key delete actions must be preserved in any future staging-parity migration; a column-name-only fixture is insufficient.

A source-only schema migration has now been prepared at `supabase/r42/account_export_staging_source_parity.sql`. It defines all five missing export sources and the two missing catalogue parents from the observed production column types, nullability/defaults, CHECK constraints, primary/foreign keys and delete actions, non-primary indexes, generated search vector, RLS policies and table grants. The two catalogue parents are full schema definitions, not empty one-column placeholders; they are created empty and receive no production catalogue rows. This migration is wired into CI as a generated migration on a disposable local Supabase stack only.

`scripts/test-account-export-source-fixture-parity.sql` now checks the resource/category column shapes and generated vector, catalogue admin/public-read policies, role grants, all seven tables' RLS, the five mapped source tables' constraints and indexes, reviewer/actor FK delete actions, and the parent-submission model. `scripts/test-account-export-snapshot-v1.sql` now seeds valid synthetic resource and category parents so the real contribution-item foreign keys are exercised.

**Current decision:** do not apply this migration to hosted R42 staging yet. The source is prepared, but hosted staging is unchanged. Before any hosted application, verify every target relation is still absent, inspect the full schema diff, check the Data API exposure configuration, and confirm that the empty catalogue parents will not disrupt staging consumers. No production or hosted staging schema was changed by this work, and no application row data was queried.
