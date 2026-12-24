# R42 production GEA migration candidate — 2026-12-24

## Disposition

This is a **production-specific additive migration candidate**, not a production deployment approval. It is stacked on PR #180 so it inherits the exact 52-source clean-room replay gate. All final validation is to run in a disposable local Supabase stack initialized from the exact 29 SQL statements recovered in order from the production migration ledger, followed by the eight candidate migrations.

No hosted Supabase migration has been applied. Production and hosted staging remain unchanged. `EM_R42_LEARNING_RECORDS_ENABLED` stays `false`.

## Production baseline reconciled

Read-only production snapshot on 2026-12-24:

- Supabase project: `fxxjainrhtdezyzbqynn`, PostgreSQL 17.11, `ACTIVE_HEALTHY`.
- 29 applied migration-ledger entries; the newest production migration is `20261222115255_global_curriculum_science_english_v1_3_0`.
- 24 application tables (16 public, 8 private); RLS is enabled on all 24.
- The production curriculum registry migration has already been verified byte-for-byte against the hardened canonical `main` migration. The staging curriculum registry variant is not used.
- The active production Edge Function inventory does not include the GEA learner-record, consent, tenant-authority, evidence-disclosure or assigned-evidence services.

The exact 29 production SQL statements are archived at `supabase/releases/r42-production-candidate-2026-12-24/exact-production-baseline/` with byte counts and Git blob SHA-1 provenance (301,506 bytes total). All 14 Global Curriculum migrations in that archive are byte-identical to the tracked canonical curriculum files. The eight new candidate versions follow the production ledger final version `20261222115255`; no historical version is renamed or reused.

The fifth production migration grants access to `public.profiles`, a table that existed before the recorded 29-migration ledger. The table's live definition, foreign key, check constraint, RLS state, four self-only policies and role grants were inspected read-only. CI recreates only this empty table and its access boundary from `scripts/r42-production-pre-migration-profiles.sql`, as a separately labelled `20261114000000_ci_production_profiles_baseline` prerequisite before the 29 ledger migrations. No profile rows are copied; this scaffold is not counted as a production migration.

## Candidate migration sequence

| Order | Migration | Function |
|---:|---|---|
| 1 | `20261224112103_r42_prod_institutional_tenancy_v1` | Opaque learner principals, tenant registry/hierarchy, scoped role grants, verified relationships and append-only authority journal |
| 2 | `20261224112104_r42_prod_learning_evidence_events_v1` | Consent event ledger, server-side assessment sessions and learner evidence events |
| 3 | `20261224112105_r42_prod_learning_evidence_consent_provenance_v1` | Binds assessment/evidence writes to the exact consent event |
| 4 | `20261224112106_r42_prod_tenant_authority_services_v1` | Dual-control tenant provisioning/verification and request-time capability authorization |
| 5 | `20261224112107_r42_prod_universal_evidence_disclosure_v1` | Purpose-specific identity mapping, learner disclosure decisions, domain-pack/crosswalk registries and consent-aware evidence resolution |
| 6 | `20261224112108_r42_prod_tenant_assigned_evidence_read_v1` | Server-only assigned-learner evidence reference resolver |
| 7 | `20261224112109_r42_prod_owner_requested_learning_record_deletion_v1` | Service-role-only learning-record deletion after the trusted consent-block marker is set; it is not whole-account deletion |
| 8 | `20261224112110_r42_prod_privileged_function_execute_hardening_v1` | Explicit RPC grants and safe default EXECUTE privileges for future public functions |

All eight SQL files are derived from canonical `supabase/r42/` source modules. Each migration header records the source path and source Git blob SHA-1. The first migration explicitly revokes private-schema usage from `PUBLIC`, `anon` and `authenticated`.

The final production candidate intentionally omits the canonical source module's `consume_ask_quota(uuid,date,integer)` revoke/grant block. That existing production RPC was separately read-only audited on 2026-12-24 as SECURITY INVOKER, non-executable by `anon` and `authenticated`, and executable by `service_role`. The clean-room local baseline does not contain that production-only RPC, so the candidate preserves the already-correct production function without assuming it exists in every target. The remaining assessment RPC hardening and future-function default ACL changes are applied.

## Security and activation boundaries

- Private tenant, authority, identity and disclosure tables are RLS-enabled and server-role-only.
- `public.learning_evidence_events` grants authenticated users **read-only access to their own rows** using an `auth.uid() = user_id` RLS policy. It grants no client insert/update/delete.
- Consent events and assessment sessions are server-role-only.
- Tenant, disclosure, assigned-evidence and learning-record deletion RPCs are not client-callable; service-role grants are explicit.
- New public functions created by `postgres` receive no default EXECUTE grants to `PUBLIC`, API roles, or `service_role`; each future RPC must explicitly grant only its intended caller.
- Migrations create schema and routines only. They seed no institution, operator, learner identity, consent, evidence, disclosure, curriculum pack or tenant membership.
- The frontend learner-record flag remains `false`. No Edge Function is deployed by this candidate, and no real learner data flow is enabled.

The learner-record deletion routine is one part of a learner-data lifecycle. It does **not** implement whole-account deletion or external-provider deletion.

## Explicit exclusions

This candidate deliberately does not include or activate:
- Complete 22-category learner account export.
- Whole-account closure, deletion outbox, provider deletion receipts or PayPal cancellation.
- Account restore replay, backup inventory, Storage object restoration or AWS–Supabase invocation.
- K-ID/age-assurance provider integration.
- Global Curriculum migrations already present in production.
- Any production feature-flag change or Edge Function deployment.

Those remain separate gates and must not be represented as complete because this schema candidate passes.

## Validation plan

The branch CI now reconstructs the **exact 29-migration production baseline** from the archived SQL statements, then applies the eight actual versioned GEA candidate migrations in the same disposable Supabase project. The local sequence is one empty pre-ledger `profiles` scaffold, 29 exact production migrations and eight candidate migrations (38 SQL files total; 29 remain the exact recorded production migration count). It then runs:

1. Source-module hash and migration-order checks.
2. PostgreSQL 17 schema, RLS, append-only and tenant-authority negative-authorization checks.
3. A candidate-specific SQL audit for the 17 required tables, RLS, private-schema and table ACLs, own-row learner evidence access, service-role-only RPCs, explicit SECURITY DEFINER search paths and zero seeded operational records.
4. Existing backend RPC ACL and default-function-privilege tests.
5. Real local Auth/JWT/Edge Function/RLS learner evidence, tenant-authority and disclosure integration tests.
6. The separate exact 52-source R42 staging clean-room replay gate.

The local tests are synthetic and disposable. A passing result is necessary, but not sufficient, for production rollout.

## Exact-head CI evidence — 2026-12-24

The earlier candidate run [51576246010](https://github.com/HamUniversal/Einsteinminds/actions/runs/51576246010) passed 105/105 steps, but its disposable database reconstructed only the 14 checked-in Global Curriculum migrations before applying the candidate. It did **not** replay all 29 production migrations. That result is historical local validation, not production-baseline acceptance.

The exact production baseline and GEA candidate passed GitHub Actions run [51579937774](https://github.com/HamUniversal/Einsteinminds/actions/runs/51579937774) on candidate commit `94c652b97830f38645cbe5fb6f847016fabec67b`: **106 steps passed, zero failed, zero skipped**.

This run applied one CI-only empty `public.profiles` pre-ledger scaffold, all 29 exact production migration statements, and all eight GEA candidate migrations (38 SQL files total). The 29 production statements matched their archived byte counts and Git blob hashes; all 14 curriculum statements matched their tracked source files byte-for-byte. The GEA 17-table RLS/ACL/empty-state audit, backend RPC/default-privilege checks, real local Auth/JWT/Edge Function/RLS integration, and the independent 52-source staging clean-room replay all passed. The profiles scaffold copied no profile rows. Supabase and CI containers stopped successfully.

No hosted staging or production project was modified.

## Backup and recovery review — 2026-12-24

The connected Dropbox folder exposes two encrypted production SQL backup images dated 2026-12-18 (4,231,168 bytes each). The backup script and scope receipt explicitly exclude Supabase Auth users, Storage object bytes, Edge Function source/configuration, project secrets/provider settings, DNS and Hostinger site files. The offsite-copy script uses AES-256 disk-image encryption and read-only checksum verification. A later 2026-12-20 encrypted copy is referenced in prior local verification records but was not discoverable in the connected Dropbox folder during this review; its current offsite presence and readability were not reverified.

**Disposition:** the located artifact is useful database backup evidence, but it is not a complete platform recovery point. Full Auth, Storage, Edge Function/configuration, secrets and site restoration remain unproven. No fresh backup was created and no restore was initiated.

## Hosted staging acceptance — read-only — 2026-12-24

The hosted R42 staging project already contains 54 migrations and the GEA, learner-record, export-preview, account-closure and restore schemas/functions. It is not a clean target for replaying the eight production candidate migrations. No staging migrations or rows were changed.

Read-only checks confirmed RLS on the inspected GEA/lifecycle tables, no `private` schema usage for `anon` or `authenticated`, service-role-only access to sensitive private/consent/session tables and privileged RPCs, and an authenticated read-own-only policy for learner evidence. A rollback-only session test using a non-existent synthetic user ID returned zero evidence rows.

Staging contains existing learner evidence, assessment, consent and tenant-authority rows, so provisioning, consent, deletion, closure and restore write tests were deliberately not run. Account export remains explicitly staging-only, disabled by default and non-deployable. The closure worker identifies itself as synthetic-only and does not claim provider deletion. This is a read-only security acceptance, not a full synthetic lifecycle test.

## Production change status

| Boundary | Current state |
|---|---|
| Git candidate files | Added on `engineering/r42-production-gea-migrations-20261224` |
| Hosted staging database | Unchanged |
| Production database | Unchanged |
| Production Edge Functions | Unchanged |
| Learner-record frontend flag | `false` |
| Learner export | Disabled and incomplete |
| Account closure / provider deletion | Not implemented end-to-end |
| Full Auth/Storage restore assurance | Not proven |
| Production promotion approval | **Not approved** |

Despite the successful CI result, no hosted migration is approved. Before any hosted rollout, the candidate still requires exact 29+8 baseline CI success, independent review of the production schema and RPC ACL diff, a fresh verified full-platform backup covering Auth and Storage, an agreed rollback/recovery procedure, write-enabled synthetic tenant-isolation and lifecycle acceptance in a clean staging project, and separate production-change authorization.