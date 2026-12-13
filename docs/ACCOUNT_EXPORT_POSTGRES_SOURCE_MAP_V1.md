# Account Export Postgres Source Map v1

**Status:** Source-only mapping and synthetic schema/row tests. No live adapter or export endpoint.  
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

For direct-owner sources, the adapter must apply the physical owner predicate on every page (for example, .eq(spec.ownerColumn, ownerSubject)) and retain RLS as defense in depth. For contribution children, it must use .in(spec.relatedSubmissionColumn, relatedSubmissionIds); an empty ID list must resolve to an empty result, never an unfiltered table read. Apply the stable orderBy columns in the map before translating the orchestration cursor into a page/range. The required source columns and stable ordering keys are checked against the committed schema snapshot.

Supabase's current JavaScript query documentation shows owner filtering with .eq(), selected-column queries, ordering, and limits; see https://supabase.com/docs/guides/api/sql-to-api. However, the Ask-usage table is in the private schema. Supabase documents that public is exposed by default and custom schemas require explicit exposure and grants; a private schema is not automatically reachable through the Data API. See https://supabase.com/docs/guides/api/using-custom-schemas and https://supabase.com/docs/guides/api/securing-your-api. This project's private-schema Data API exposure was not inspected. Do not expose private solely for export. A future adapter must use a narrowly scoped service_role-only RPC or an approved direct-database path, preserving explicit user_id filtering and RLS; no such path is implemented here. The adapter itself remains future work and must be tested against isolated synthetic records before it can read production data.

## Synthetic acceptance

scripts/test-account-export-postgres-source-map.mjs verifies that:

1. Every mapped table and selected column exists in the read-only production schema snapshot.
2. Every direct-owner filter uses the exact observed physical owner column.
3. Pagination order matches the table primary key (including the three-column item key).
4. Contribution child rows are scoped only through the authenticated owner's submission IDs.
5. Foreign submission IDs cause the entire child projection to fail closed.
6. Third-party created_by, reviewed_by, actor_id, and free-form audit notes are not selected or projected.
7. The projection is allowlist-based and does not forward extra database columns.

## Release boundary

This increment is documentation, schema metadata, pure mapping code, and synthetic tests only. It does not create a Supabase client, execute a live query, read Auth or learner records, create an Edge Function, add a route, run a migration, change a secret or feature flag, deploy, or delete any account data. Account-wide export remains unavailable until a real adapter, current-device handoff, policy approvals, lifecycle and retention gates, and isolated end-to-end tests are complete.
