# Global Education Architecture — Completion and Release Control v1

**Audit date:** 23 December 2026  
**Status:** **NOT production-complete.** This document is the current engineering control record, not a declaration that GEA is launched.  
**Production application:** https://www.einsteinminds.com/  
**Source of truth:** `main`  
**Production Supabase:** `fxxjainrhtdezyzbqynn`  
**Isolated R42 staging:** `ndbqwonnbxhrcgzhnulb`

## 1. Executive disposition

Einstein Minds has a functioning production application and the Universal Personalization Engine (UPE) Phases 1–4 were merged and deployed on 23 December 2026. That release adds explicit account preferences, goal-based recommendations, recommendation explanations and session-only feedback, and an On/Off switch for AI-response personalization.

UPE is one layer of the Global Education Architecture (GEA); it is **not** GEA completion.

The remaining GEA work is split across staged source and database increments. The database and functions for institutional tenancy, consented evidence disclosure, educator-scoped evidence reads, account export, account closure and restore quarantine exist in the isolated R42 staging project. They are not deployed in the production project. The staging registries are not provisioned for real institutions, and the evidence events remain undisclosed. Export remains incomplete and disabled. External deletion receipts and full-platform recovery proof remain absent.

**Release decision:** Keep production R42 learner-record capture disabled, do not seed real tenant or learner records, do not enable learner export, do not run real account closure, and do not promote staging schema/functions to production until the acceptance gates in this document pass and the release is separately approved.

## 2. Verified environment boundary

| Area | Production — verified | R42 staging — verified | Release interpretation |
|---|---|---|---|
| App hosting | Hostinger Node.js site auto-deploys repository `main`; UPE commit `b55fe998b6fb5bf44c554fbe5a159094c7405486` deployed successfully on 23 Dec. | Staging is a separate Supabase project; not the public app production environment. | A merge to `main` is a production event because Hostinger auto-deploy is enabled. |
| Database migration history | 29 recorded migrations; current sequence includes base app and Global Curriculum migrations. No R42 tenancy, evidence-consent, tenant-disclosure, account-closure or restore-quarantine migrations. | 52 recorded migrations, including R42 tenancy, consent provenance, authority services, evidence disclosure, account export, closure and restore replay. | Staging database changes do not imply production schema exists. |
| Institutional tenancy | No tenant registry, principal mapping, tenant role grants, hierarchy or institutional learner relationship schema in production. | Private tenancy/authority tables exist with RLS and server-only access; tenant/principal/role/hierarchy registries are empty. | No real institution is provisioned or authorized. |
| Learner evidence | No production R42 learning-evidence or consent-ledger tables; production client flag remains `EM_R42_LEARNING_RECORDS_ENABLED = false`. | 18 pre-existing evidence events and one consent event were counted. No disclosure events exist; the events remain held and were not projected or modified by this audit. | No portable learner record or institutional disclosure is released. |
| Evidence authorization | No tenant-aware production route or institutional membership service. | Tenant authority, disclosure resolver and assigned-evidence-read functions are ACTIVE with JWT verification; synthetic negative authorization checks are documented. | Staging APIs do not prove all production routes are tenant-isolated. |
| Account export | No production account-wide export endpoint; the complete 22-category archive is unavailable. | Export core, source map, snapshot RPC and staging preview exist. | Export remains `incomplete`, `deployable: false`, and disabled. |
| Account closure | No production closure ledger, scoped outbox, tombstone sidecar, completion receipt or restore quarantine. | Durable closure/outbox, Auth-deletion evidence binding and restore replay/quarantine structures exist. Staging closure/receipt/evidence/restore queues were empty at the audit. | Synthetic staging tests do not authorize deletion of a real account. |
| Recovery | Production logical backups and a Hostinger archive have been exercised separately; managed Auth/Storage, Storage object bytes, secrets/configuration, provider data and full restore are not covered by those proofs. | Restore replay v2 and quarantine/release-check structures exist. No active restore quarantine or release checks were present in the audit. | Full-platform recovery and tombstone replay remain unproven. |

### Staging source reconciliation snapshot

The 23 December source audit records **52 applied staging migrations**. All 52 exact original SQL statement payloads were recovered read-only from staging `supabase_migrations.schema_migrations.statements[1]` and are archived under `supabase/releases/r42-staging-2026-12-23/exact-migration-sources/`, with Git blob SHA, version/name, ledger order and byte/character counts. The archive also retains 21 supporting R42 SQL modules and four historical eligibility/age-assurance candidates (77 SQL artifacts in total). A Git-blob comparison against production `main` commit `b55fe998b6fb5bf44c554fbe5a159094c740548` found **14 exact content matches**: 13 Global Curriculum migration sources and the consent-provenance SQL module. `global_curriculum_registry_v1` has a same-name `main` migration whose only normalized non-comment differences are two additions in `main`: explicit creation of the `private` schema and revocation of public/anon/authenticated schema access. The staging baseline had created the schema earlier. The other **37 staging SQL sources have no exact blob match** in the current `main` tree. These results are recorded in the manifest. All recovered staging sources remain outside `supabase/migrations`; source recovery and hash comparison do not establish schema-effect parity, safe dependency order or successful clean-room replay. Those gates remain open; no hosted staging or production migration has been executed.

### Current-head local integration acceptance — 23 December 2026

The current clean-main GEA branch head `2fca34c310a67c6f1da1f76964bf47a2417b178e` passed both the exact-head PR validation ([run #51307146300](https://github.com/HamUniversal/Einsteinminds/actions/runs/51307146300)) and the complete push validation ([run #51307127427](https://github.com/HamUniversal/Einsteinminds/actions/runs/51307127427)). The latter completed the disposable local Supabase stack, including:

- PostgreSQL 17 schema, RLS, append-only and negative tenant authorization checks.
- Backend-only SECURITY DEFINER RPC ACLs and future function default-privilege regression checks.
- Real local Auth/JWT and Edge Function tests for learner eligibility/consent, withdrawal during Tutor generation, atomic evidence completion and production/preview Agent parity.
- Dual-control tenant provisioning and independent verification, exact scoped role grants, deny-by-default behavior, revocation and append-only audit.
- Institution-specific learner disclosure and assigned educator read, including notice-hash integrity, per-tenant non-correlatable pseudonyms, cross-tenant denial, withdrawal, policy provenance and privacy minimisation.
- Clean shutdown of the disposable Supabase stack.

These synthetic records were created only in the temporary CI database and removed with that disposable stack. This is source-level/local integration acceptance; it is not a hosted staging deployment, not production rollout approval, and does not resolve the incomplete exact 52-migration source parity described above.

### Production database inventory note

The production application inventory confirms the existing profiles, workspaces, resource catalogue, contribution and curriculum-related tables. The R42 tenant, consent/evidence, closure and restore structures are absent. This is why staging-only R42 features must not be described as production capabilities.

### Global Curriculum note

The production curriculum registry is an initial source/metadata and progression foundation, not a complete international K–12 curriculum. The current private metadata inventory includes 18 education-system records, 35 curriculum profiles, 77 source references, 5 outcome records, 12 crosswalk records and 127 progression observations. Source metadata and progression observations are not, by themselves, jurisdiction-approved teaching content. Rights review, educator validation and subject/jurisdiction coverage remain separate curriculum release gates.

## 3. GEA workstreams and acceptance gates

### GEA-0 — Canonical source and deployment parity

**Current state: EXACT 52-VERSION STAGING SQL SOURCE SET RECOVERED; REPLAY AND PROMOTION GATES OPEN**

The R42 migration history and GEA-related Edge Functions deployed to staging are now inventoried on this clean main-based review branch. All 52 applied staging SQL statements are archived with exact hashes. All 15 relevant staging Edge Function bundles are recorded by version, bundle SHA-256 and JWT setting. Exact deployed source snapshots for the 10 files that were different or absent from the active branch are preserved under `supabase/releases/r42-staging-2026-12-23/deployed-edge-function-sources/`; seven complete bundles match the branch source exactly. Two additional staging candidates remove the stale Netlify origin from age assurance and preserve bounded PKCE callback parameters without allowing arbitrary redirects. Both candidates passed exact-head CI and full local Supabase/Auth/JWT integration (98/98 each), but neither has been deployed; a real hosted staging PKCE round-trip remains open. The branch includes the exact staged account-export preview and closure request/outbox function bundles from their historical review branches. No hosted staging or production migration/function deployment has been performed. Migration schema-effect review, clean-room replay and rollout parity remain open.

Current source integration on PR #177:

- Adds tenant registry, tenant-authority, learner-relationship and data-flow governance contracts and schemas.
- Adds private tenancy/authority, consent-provenance, disclosure-resolver and assigned-evidence-read SQL modules, plus the three corresponding JWT-authenticated Edge Functions.
- Adds tenant dual-control/ACL and negative authorization tests, adapter tests, and the institution-specific disclosure-to-educator-read local Auth/JWT integration suite.
- Imports the staging account-export preview and staging account-closure request/outbox worker source bundles from their reviewed source branches; these remain staging-only and do not activate learner export or real account deletion.
- Age-assurance/Auth-callback candidate source validation passed on its code head: PR #51319190459 and full disposable local Supabase/Auth/JWT/RLS integration #51319184397 both passed 98/98.
- The final archive/documentation/hash-regression head `a83a2fc63db4ce6693d4f8709120d05e7101237f` was revalidated: [PR validation #51320234829](https://github.com/HamUniversal/Einsteinminds/actions/runs/51320234829) passed 98/98 and [full local Supabase/Auth/JWT/RLS integration #51320221320](https://github.com/HamUniversal/Einsteinminds/actions/runs/51320221320) passed 98/98. These runs validate the candidate source/tests and source-hash records only; hosted staging functions remain on their archived versions.
- Synthetic tenants, operators, principals, learner evidence and disclosure rows existed only in the disposable local CI database. No tenant, operator, principal or learner data was provisioned in hosted staging or production; no migration or function deployment was performed by PR #177.

Acceptance status:

1. [x] Recover all 52 applied staging migration SQL payloads from the staging migration ledger. Preserve exact timestamped version/name, ledger order, Git blob SHA, byte count and character count. The 52 files are in the protected release archive and are deliberately outside deployable migrations.
2. [ ] Compare each exact staging SQL payload with the current `main` migration baseline; resolve existing canonical counterparts, dependency ordering, duplicate effects and migration safety. Perform a clean-room replay against a fresh isolated Supabase project before considering a deployable ordered chain.
3. [partial] Inventory all 15 deployed staging Edge Functions by version, bundle SHA-256 and `verify_jwt`, and hash-check exact snapshots for changed/untracked deployed files. Seven complete deployed bundles match current branch source; the remaining bundles need separate reconciliation/rollout. The two `verify_jwt=false` routes use explicit alternative request handling: age assurance validates learner Bearer tokens and provider webhook HMAC; the Auth callback is GET-only and redirect-only. Source candidates now remove the stale Netlify origin and preserve bounded PKCE/email-verification parameters, with both candidate suites passing 98/98 PR and 98/98 full local Supabase CI. These candidates are not deployed; real staging PKCE round-trip, provider mode/secrets verification and exact staged parity remain open.
4. [x] Run full PostgreSQL 17 schema/RLS/ACL and disposable local Supabase Auth/JWT/Edge Function integration, including cross-tenant negative tests (run #51307127427). Re-run on the final archive/documentation head before marking this gate complete.
5. [x] Keep production migrations and deployments separate from staging validation. No production or hosted-staging migration/function deployment is performed by PR #177.

### GEA-1 — Institutional tenancy and authority

**Current state: STAGING FOUNDATION ONLY**

Staging foundations were originally introduced in PRs #104–#107 and #109–#110. Their schemas, SQL modules, Edge Functions and tests are now integrated on clean current-main review branch PR #177, and the local dual-control/tenant-scope integration suite passed. This is not a hosted staging deployment or proof of complete educator UI, roster or institutional route coverage.

Acceptance requires:

1. An independently verified tenant registry and operator bootstrap with dual control; no unverified self-provisioning.
2. Verified principal-to-tenant role grants with exact learner/resource scope, expiry, revocation and no implicit parent/child membership inheritance.
3. Request-time capability checks and tenant-scoped database predicates on every applicable learner evidence read, write, review, export and administrative route.
4. Negative integration tests proving tenant A cannot read, mutate, disclose, export, or infer tenant B records; unassigned educators receive no evidence; guardian relationship alone confers neither access nor consent.
5. A minimal educator/institution UI and an explicit identity/roster integration plan before any real institution pilot.

No tenant, principal, role grant, hierarchy link or learner relationship may be seeded merely to make a dashboard appear complete.

### GEA-2 — Consent-bound portable learning evidence

**Current state: STAGING FOUNDATION; UNIVERSAL PROJECTION HELD**

Staging work includes consent provenance (#106), fail-closed adapter (#108), disclosure resolver (#109) and educator evidence read (#110). PR #177 imports those backend sources and adds the current UPE Agent/preview-compatible provenance changes: exact consent event ID on source evidence, Tutor policy version `52.0.0`, policy reference `tutor-policy-r52-adaptive-cadence`, and a server execution reference bound at assessment issuance. The Agent and Tutor-preview bundles remain byte-identical. The current-head local Auth/JWT integration passed for source evidence, consent withdrawal, per-tenant pseudonymisation, institution-specific disclosure, assigned educator reads and withdrawal denial. The PR remains undeployed to hosted staging/production; exact staging migration parity and mapping/release gates remain separate.

Acceptance requires:

1. Every event has immutable same-learner consent provenance and exact Tutor policy/execution provenance; no inference or fabricated historical backfill.
2. Each disclosure request has a current exact learner/tenant/purpose authority grant and a current accepted notice/policy version. Withdrawal must make subsequent disclosure fail closed.
3. Only released domain packs, educator-reviewed/effective competency crosswalks and approved purpose-policy mappings may enter the canonical Universal Learning Evidence envelope.
4. Validate canonical evidence schema compatibility, source provenance, scope minimization, and no raw Auth UUID, thread ID or assessment attempt key in institution-facing payloads.
5. End-to-end tests cover authorized reads, wrong tenant, wrong learner, unassigned educator, expired/revoked grant, withdrawn consent, missing mapping and unsupported event type.
6. Release the educator-facing UI and audit/export controls only after the server-side path passes.

The 18 existing staging evidence events remain held until they independently satisfy all mapping, consent, provenance and authorization gates. Do not force their projection or create sample institutional records in live environments.

### GEA-3 — Complete account export and deletion lifecycle

**Current state: PARTIAL STAGING IMPLEMENTATION; RELEASE BLOCKED**

The source work is split across PR #41, #114–#116 and #144. The archive contract has a 22-category coverage model; it remains incomplete and not deployable. Staging provides an Auth-verified preview and a synthetic-only closure worker, not a production lifecycle.

Acceptance requires:

1. All 22 account data categories have an owner-scoped source map, stable schema, deterministic pagination, overflow checks, third-party-data exclusions and verifiable archive manifest.
2. The learner-facing export uses verified Auth ownership, flushes cloud workspace state before capture, clearly labels data not controlled by Einstein Minds, and remains usable without exposing secrets or credentials.
3. Deletion first freezes account activity and revokes or invalidates active sessions/tokens; retries are idempotent and crash-resumable.
4. All in-scope Einstein Minds data stores, Auth references, Storage objects and internal copies have explicit, tested dispositions.
5. PayPal, AI processors, hosting/runtime logs, telemetry and other processors need real account-specific adapters and independent deletion/cancellation receipts. A public policy, mock response or local fixture is not a deletion receipt.
6. Retention exceptions and immutable audit records follow the owner-approved schedule and any applicable legal obligations; no blanket erasure claim is made for backups or statutory records.
7. A final closure receipt is emitted only when every required category has real, hash-bound evidence and postconditions; failures remain visible and retryable.

Until these gates pass, learner export remains disabled and real account closure/Auth hard-delete must not be initiated.

### GEA-4 — Full backup, restore and deletion-replay assurance

**Current state: PARTIAL DATABASE / SYNTHETIC RESTORE PROOF; FULL RECOVERY UNPROVEN**

The staging restore replay v2 has quarantine, tombstone replay, six release checks and Auth/RLS/foreign-key/billing/export/provider-egress gates. The existing AWS recovery worker was a synthetic S3/KMS smoke component, not a production outbox bridge.

Acceptance requires:

1. Enumerate and back up the complete recovery boundary: application database, Supabase Auth state, Storage metadata and object bytes, Edge Function source/configuration, secrets/configuration references, hosting assets/runtime configuration, and the external dependencies necessary to operate or restore.
2. Produce an encrypted off-device backup, verify its digest, key ownership and read-back, and verify retention/expiry behavior.
3. Connect the tombstone sidecar to the durable outbox with authenticated, idempotent and hash-verified KMS/S3 operations; do not count a disconnected synthetic Lambda as the integrated recovery path.
4. Perform an isolated physical restore to a clean project/environment. Verify Auth identities and sessions, Storage objects, RLS, foreign keys, billing links, disabled export/traffic, provider egress isolation and required release checks.
5. Replay deletion tombstones and prove deleted subjects remain detached and quarantined; only then may restore traffic be released.
6. Record RTO/RPO observations and a signed/immutable recovery evidence manifest. A SQL dump replay alone is not full-platform recovery.

No restore may overwrite production as part of validation.

### GEA-5 — Curriculum, localization and learning kernel

**Current state: INITIAL GLOBAL FOUNDATION, NOT COMPLETE WORLDWIDE COVERAGE**

UPE and the Universal Learning Kernel provide a personalization and contract layer. Global Curriculum includes early jurisdiction/source/strand metadata and selected mathematics/science/English progression content. Completion requires approved content coverage by jurisdiction, subject and age/grade; rights-cleared sources; educator review; accessible localization; versioned outcome/crosswalk approval; and regression validation. Registered jurisdictions or sources are not a representation of a complete K–12 curriculum.

## 4. Promotion sequence

1. **Source reconciliation:** complete GEA-0; bring the ordered R42 SQL/function sources under version control on an updated branch and run exact-head CI.
2. **Tenant isolation:** finish GEA-1 in disposable local CI and isolated staging with synthetic identities only.
3. **Evidence portability:** finish GEA-2, leaving unqualified historical events held.
4. **Account lifecycle:** complete the 22-category export and all real deletion/processor receipts under GEA-3.
5. **Recovery:** complete GEA-4 with full physical restore and tombstone replay.
6. **Curriculum coverage:** continue GEA-5 as a separately versioned content/rights/educator approval programme.
7. **Release review:** approve a production migration and function rollout only after all applicable release gates, security review, rollback plan, privacy/jurisdiction review and exact-head validation pass.

A green unit test, empty staging registry, successful staging function deploy or local logical backup is not a substitute for these acceptance gates.

## 5. Current source work and dependency record

| PR | Workstream | Current disposition |
|---|---|---|
| #103 | Draft mathematics fractions domain pack / parent of governance stack | Draft; not production-approved. |
| #104–#107 | Governance contracts, private tenancy, immutable consent, tenant authority | Draft stacked work; staging foundations exist; tenant registries remain empty. |
| #108–#110 | Canonical adapter, disclosure resolver, assigned educator evidence read | Draft stacked work; portions deployed to staging only; projection held and no educator UI. |
| #114–#116 | Account impact, production directory source baseline, closure policy/export map | Draft stacked work; export incomplete; closure release gates remain open. |
| #144 | Staging-only closure outbox/worker and restore guardrails | Draft source; deployed staging request/outbox bundles now match the imported source exactly and are validated in PR #177's latest 98-step full local integration. No hosted function deployment or real account deletion. |
| #142 | Production/current-state architecture map | Draft documentation branch; its base predates the 23 Dec UPE merge and needs refresh before use as a canonical current-state record. |
| #41 | Learner-owned learning-record export/deletion | Draft; limited evidence lifecycle operation, not complete account-wide export/deletion. |

The source and deployment state must be reconciled as a dependency chain. Do not merge individual stacked PRs around their base prerequisites or retarget the whole divergent stack to `main` without a reviewed integration plan.

## 6. Non-negotiable safety controls

- Production `EM_R42_LEARNING_RECORDS_ENABLED` stays `false`.
- No production tenant, operator, principal, learner relationship, consent event, evidence event or disclosure decision is seeded for acceptance testing.
- No staging learner event is promoted or disclosed merely because a new route exists.
- No real account is deleted and no provider deletion is claimed without independent evidence.
- Learner account export remains disabled while the 22-category archive is incomplete.
- No production database migration, Edge Function deployment, Auth deletion, DNS/hosting change or provider-side configuration change is part of this source-reconciliation work.
- New client-visible tables require RLS and narrowly scoped policies; private/internal relations remain unavailable to `anon` and `authenticated`; service-role credentials never enter browser code.
- Any production promotion must be a separate reviewed release after the acceptance gates above are evidenced.

## 7. Definition of GEA complete

GEA may be marked complete only when:
- the production source and migration ledger are reproducible from the reviewed repository;
- institutional role and learner data access are fully tenant-scoped and negative-tested;
- portable learner evidence is consented, provenance-complete and policy/curriculum mapped;
- all 22 account export categories work for the authenticated owner;
- deletion has real receipts and verified postconditions across the full account data-flow boundary;
- full encrypted recovery and tombstone replay pass in an isolated environment;
- the curriculum coverage statement matches actual approved jurisdiction/subject content;
- the production release passes exact-head CI, security review and a separate owner-authorized rollout.

**Until then, Einstein Minds is production-live with UPE enabled, while GEA remains in staged, partial implementation.**
