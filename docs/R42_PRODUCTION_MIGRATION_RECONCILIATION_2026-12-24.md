# R42 production migration reconciliation — 2026-12-24

## Decision

**Production GEA promotion is not approved.** This record defines the safe reconciliation path; it is not a migration script or authorization to apply DDL.

The exact 52-entry R42 staging SQL chain is now clean-room replay-tested, but the staging ledger is not a production migration plan. Production has a separate 29-entry migration history and an existing curriculum deployment. A direct replay of the staging chain would be an unsafe substitution for a reconciled, canonical production sequence.

## Evidence snapshot

All production checks below were read-only catalog queries on Supabase project `fxxjainrhtdezyzbqynn` on 2026-12-24. No application data rows were read and no hosted database was modified.

| Item | Verified production state |
|---|---:|
| Applied migration ledger entries | 29 |
| Public application tables | 16 |
| Private application tables | 8 |
| Total application tables | 24 |
| Application tables with RLS enabled | 24 / 24 |
| Application tables missing RLS | 0 |
| GEA tenant registry / principal mapping | Absent |
| Learner evidence and consent provenance | Absent |
| Account-closure / outbox / completion receipts | Absent |
| Tombstone sidecars / restore-replay objects | Absent |
| GEA-domain functions matching the audited names | 0 |

The existing production tables include `institutional_access_requests`, `user_workspaces`, `user_entitlements`, `profiles`, `paypal_subscriptions`, and `paypal_webhook_events`. These are existing product objects; they are **not** substitutes for a verified GEA tenant registry, learner-principal map, consent/evidence ledger, or account-closure lifecycle.

The existing `public.resource_verification_evidence` table is resource-verification evidence; it is not the missing learner evidence event store. The existing `private.ask_usage_daily` table contains `user_id`, `usage_date`, `prompts_used`, and `updated_at`; it is one potential export input, not proof of complete account export.

All 24 current application tables have RLS enabled. This is a table-level catalog result only; it does not certify each policy predicate, RPC authorization path, tenant boundary, or user-visible workflow.

## Migration-source reconciliation

The isolated R42 staging project `ndbqwonnbxhrcgzhnulb` has 52 ordered migrations. Their exact applied SQL payloads were recovered from the staging migration ledger and archived with original version/name, byte count, and Git blob SHA under:

`supabase/releases/r42-staging-2026-12-23/exact-migration-sources/`

Against canonical main commit `8e6addd0c11946ef784d5d2e4581863c87a4088d`, the source comparison is:

| Classification | Count | Meaning |
|---|---:|---|
| Exact versioned migration matches | 13 | Existing canonical versioned SQL content |
| Exact reusable R42 support-module matches | 7 | Reusable SQL modules, not migration-ledger entries |
| Same name, different content | 1 | `global_curriculum_registry_v1`; requires schema-effect review |
| No exact content match | 31 | Requires source/dependency/application review |

The 52 archived sources passed clean-room replay in a disposable local Supabase database. GitHub Actions run [51562959859](https://github.com/HamUniversal/Einsteinminds/actions/runs/51562959859) completed with 104 successful steps, zero failures, and zero skipped steps. Its database audit checked the ordered 52-entry ledger, required core GEA objects, RLS, private-schema and privileged-function ACLs, and absence of seeded tenant/learner/closure/tombstone/restore operational records.

This is proof of SQL replay in an isolated local environment. It is **not** hosted-staging deployment proof, production deployment proof, provider deletion proof, Auth/Storage restore proof, or proof that the learner-facing application is wired to every GEA routine.

## Production curriculum must be treated separately

Production already records 14 Global Curriculum migrations under production-specific timestamps. The staging chain also contains 14 curriculum migrations. Its registry migration differs from current main by three lines: current main adds `create schema if not exists private;` and revokes `USAGE` on the private schema from `PUBLIC`, `anon`, and `authenticated`. The production-applied registry statement (version `20261222084205`) was compared database-side against the canonical main migration: both are 20,796 characters and both have MD5 `27a9156bfe6015b18db8796c41395c6f`. This proves the production-applied SQL matches the current canonical main migration exactly; the archived staging variant is the less-hardened variant.

Therefore:

1. Do not apply the staging curriculum migrations as a second chain.
2. Keep the production-applied, hardened current-main registry migration as canonical; do not copy the weaker archived staging payload.
3. Preserve the production curriculum migration ledger; do not rewrite historical versions to imitate staging.
4. Continue reviewing the live curriculum table constraints, seed records, and RPC behavior independently of migration-source parity.

The current production catalogue functions observed by the function inventory are `curriculum_catalogue_preview_v1` and `curriculum_catalogue_v1`.

## Proposed promotion sequence — gated, not yet authorized

1. **Freeze source inputs.** Pin the canonical main SHA and retain the exact 52-source staging archive as evidence only. Reconcile all 31 non-matching sources and the one same-name/different-content migration before producing deployable migration files.
2. **Preflight production dependencies.** Re-check schemas, columns, constraints, indexes, enums, existing policies, role grants, function signatures, Auth foreign keys, Storage buckets/policies, and all relevant Edge Function versions. Abort on any unreviewed collision or unexpected object.
3. **Promote the tenant control plane first.** Review and stage principal references, tenant registry/hierarchy, verified operator authority, scoped/expiring role grants, and authorization routines. Then prove real tenant provisioning, scoped access, revocation, and cross-tenant denial with synthetic identities.
4. **Promote learner evidence only after runtime parity.** Review consent event provenance, learner evidence events, assessment session binding, disclosure policies, tutor provenance, and learner-assigned evidence read paths as one dependency set. Pin and verify the Edge Function source/bundle versions that write and read those records.
5. **Keep account export disabled.** Its recorded coverage matrix remains incomplete (22 source categories), its preview is non-deployable, and it does not yet prove a complete user-readable export. Do not enable the preview flag or create a production export endpoint until every category is implemented, tested, and reconciled.
6. **Keep account closure and restore replay gated.** Deploy only after every deletion category has a real adapter and verifiable receipt, including Supabase Auth, PayPal, AI processors, application logs, backup inventories, and Storage. Verify idempotent retry, pause/resume, tombstone retention, and no false completion receipt using synthetic accounts and real provider sandbox responses.
7. **Prove full recovery before production DDL.** Rehearse database, Auth users, Storage object bytes, Storage configuration, Edge Function configuration/source, secrets, and provider settings as a coherent recovery procedure. The existing logical database snapshot does not cover every platform resource.
8. **Run exact-head CI and hosted staging acceptance.** Require the complete migration sequence, RLS/ACL assertions, real authenticated application journeys, failure-path tests, export/deletion/recovery evidence, and a signed release checklist before production rollout.

A production migration sequence must be newly versioned from the reviewed canonical source and must not copy staging migration version identifiers blindly. Use additive, forward-compatible changes and a separately reviewed recovery/rollback procedure.

## Explicit no-go gates

- No direct replay of the 52 staging migrations to production.
- No second curriculum registry migration until the content drift is resolved.
- No production GEA feature-flag enablement before schema, function, Edge Function, and frontend parity.
- No learner export enablement while coverage is incomplete.
- No live account deletion or Auth-user deletion until all required category adapters and provider receipts are proven.
- No claim of full recovery until Auth, Storage, database, and operational configuration have all been restored in an isolated rehearsal.
- No production DDL as part of this reconciliation work.

## Current disposition

`productionPromotionSafe` remains `false`. The clean-room SQL replay is a completed engineering gate; production migration reconciliation, tenant onboarding/isolation proof, runtime source parity, complete export, real provider deletion, and full Auth/Storage recovery remain separate launch gates.
