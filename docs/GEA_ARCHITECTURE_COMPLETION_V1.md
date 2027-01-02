# Global Education Architecture — Completion and Release Control v1

**Audit date:** 2 January 2027  
**Status:** **NOT production-complete.** Production hosts GEA schema foundations and seven guarded authenticated routes, but learner capture, user-facing export, account deletion, processor receipts and full physical recovery remain blocked.  
**Production application:** https://www.einsteinminds.com/  
**Source of truth:** `main`  
**Production Supabase:** `fxxjainrhtdezyzbqynn`  
**Isolated R42 staging:** `ndbqwonnbxhrcgzhnulb`

## 1. Executive disposition

Einstein Minds has a functioning production application and the Universal Personalization Engine (UPE) Phases 1–4 were merged and deployed on 23 December 2026. That release adds explicit account preferences, goal-based recommendations, recommendation explanations and session-only feedback, and an On/Off switch for AI-response personalization.

UPE is one layer of the Global Education Architecture (GEA); it is **not** GEA completion.

The remaining GEA work is split across production foundations and outstanding release gates. Production has 45 recorded migrations, including institutional tenancy, learner evidence/consent, disclosure, assigned evidence reads, the server-only GEA export snapshot, account-closure persistence, the active-session guard and the non-exposed internal RLS session-freeze helper. Seven authenticated production routes are ACTIVE with `verify_jwt=true`: `tenant-authority` v2, `tenant-learning-evidence` v2, `learning-evidence-disclosure` v2, `learning-record-consent` v2, `learning-record` v2, `agent` v100 and `agent-tutor-preview` v88. The public Einstein MCP remains read-only. Production tenant, principal, role-grant, learner-relationship, consent, evidence, assessment and disclosure tables are empty; `EM_R42_LEARNING_RECORDS_ENABLED` remains `false`. The GEA snapshot RPC has ten owner-filtered tenant/evidence collections. PR #211 proves all ten are non-empty and owner-isolated across two synthetic owners; the lifecycle inventory now marks the `tenant_relationships`, `learning_evidence_and_consent` and `auth_identity` mappings complete with SHA-bound Acceptance evidence. 8 required export sources remain incomplete or unverified; lifecycle inventory v1.11.0 records the current backup inventory and the standalone AWS worker proof without treating it as a physical restore; the 22-category archive is still not a user-facing export endpoint. Production closure persistence exists without a production request/outbox/provider-deletion workflow. External deletion receipts and full-platform physical recovery proof remain absent.

**Release decision:** Keep production R42 learner-record capture disabled, do not seed real tenant or learner records for acceptance testing, do not enable learner export, and do not run real account closure. Further production promotion requires the remaining acceptance gates, privacy/jurisdiction review, a rollback plan and separate release approval.

## 2. Verified environment boundary

| Area | Production — verified | R42 staging — verified | Release interpretation |
|---|---|---|---|
| App hosting | Hostinger Node.js site auto-deploys repository `main`; UPE commit `b55fe998b6fb5bf44c554fbe5a159094c7405486` deployed successfully on 23 Dec. | Staging is a separate Supabase project; not the public app production environment. | A merge to `main` is a production event because Hostinger auto-deploy is enabled. |
| Database migration history | 44 recorded production migrations as of 31 Dec 2026, preserved in `supabase/releases/production-migration-ledger-2026-12-31/manifest.json`; includes GEA tenancy/evidence, consent/disclosure, export snapshot, closure persistence and session guard. | 52 original R42 staging SQL sources are archived and pass a clean-room replay in disposable local Supabase. | Replay proves migration executability, not full staging-to-production schema parity or production promotion safety. |
| Institutional tenancy | Private production tenant registry, principal references, role grants, hierarchy links and learner relationships exist with RLS and server-only authority. Current production tenant/principal/grant/relationship counts are zero. | Synthetic provisioning, dual-control verification, scoped grant and denial tests run in disposable local Supabase. | No real institution is provisioned or authorized; production registries remain empty. |
| Learner evidence | Production learning-evidence, consent, assessment, disclosure and provenance tables exist with RLS. Current production counts are zero. The client flag remains `EM_R42_LEARNING_RECORDS_ENABLED = false`. | Historical staging evidence remains held; newer local fixtures are generated only inside disposable CI. | No learner record is collected or institutionally disclosed in production. |
| Evidence authorization | Seven production routes are ACTIVE with `verify_jwt=true` and share the request-time session/closure-hold guard. | Local Auth/JWT/RLS tests prove active session, revoked session, closure hold, tenant scope and disclosure-denial behaviour. | Production has authenticated backend foundations; no real institutional membership or learner data is provisioned. |
| Account export | `account_export_snapshot_v2` is a server-role-only production RPC, not a user-facing export endpoint. It includes ten GEA tenant/evidence collections with owner filters. Production source tables are empty. | Two synthetic Auth owners pass non-empty tests across all ten collections, with counterparty principal/learner references excluded. The tenant-relationship and evidence/consent source mappings are now readiness-complete with hash-bound Acceptance evidence; 11 required sources remain incomplete or unverified. | Export remains `incomplete`, `deployable: false`, and disabled. |
| Account closure | The production persistence foundation is deployed (14 private tables with RLS and ten invoker-rights functions), but there are zero closure operations, unresolved outbox items or completion receipts; request, worker, provider and Auth-deletion flags remain off. | PR #236 merged and deployed `account-closure-request-staging` v8 (`verify_jwt=true`); the Auth-verified synthetic user token is now forwarded to the worker in a separate `x-r42-identity-token` header. Exact-head CI passed 123/123. This fixes a wiring defect only: no closure operation, outbox item or completion receipt was created, and processor/log/backup adapters remain unconfigured. | No real account closure or Auth hard-delete is authorized. |
| Recovery | The 2026-12-27 Supabase package contains application DB dumps, separate Auth/Storage rows and Storage object-byte artifacts; its 4,595,712-byte encrypted Dropbox image remains locked, so no physical restore has been performed. On 2027-01-03, exact provider readback captured all 18 active Production Edge Function source bundles, versions, bundle SHA-256 values and `verify_jwt` flags in `supabase/releases/production-edge-functions-2027-01-03/`. A separate read-only `production-baseline.json` records the 45-entry migration ledger, 78 extension records, PostgreSQL version, publishable-key metadata without key strings, and Hostinger runtime/database/SSL/backup settings. `environment-references.json` now records all 28 environment names and their function usage, without any values; actual secrets and Supabase project/Auth/SMTP/Realtime/Vault configuration remain unavailable through the connected tools. Hostinger Jan 2 snapshots exist: files archive `1af512056af0bbc9f4ec02c2fecf11ec` / snapshot `6b35c310` (375,292,452 bytes), plus database snapshots `e86286a8` and `14b07dec`; restore history is empty. | The new function snapshot preserves the current deployed source but has not been redeployed in an isolated target. Acceptance workflow #23 proves only the standalone restricted AWS worker. No isolated Supabase/Auth/Storage/Hostinger restore has passed. | Backups and current function source exist, but full physical platform recovery remains unproven. Hostinger restores overwrite original paths/databases and have not been run against production. |

### Staging source reconciliation snapshot

The 23 December source audit records **52 applied staging migrations**. All 52 exact original SQL statement payloads were recovered read-only from staging `supabase_migrations.schema_migrations.statements[1]` and are archived under `supabase/releases/r42-staging-2026-12-23/exact-migration-sources/`, with Git blob SHA, version/name, ledger order and byte/character counts. The archive also retains 21 supporting R42 SQL modules and four historical eligibility/age-assurance candidates (77 SQL artifacts in total). A Git-blob comparison against production `main` commit `b55fe998b6fb5bf44c554fbe5a159094c740548` found **14 exact content matches**: 13 Global Curriculum migration sources and the consent-provenance SQL module. `global_curriculum_registry_v1` has a same-name `main` migration whose only normalized non-comment differences are two additions in `main`: explicit creation of the `private` schema and revocation of public/anon/authenticated schema access. The staging baseline had created the schema earlier. The other **37 staging SQL sources have no exact blob match** in the current `main` tree. These results are recorded in the manifest. All recovered staging sources remain outside `supabase/migrations`. The exact 52-file staging chain has since passed a clean-room replay in disposable local Supabase (PR #211, 121/121 checks). Source recovery and replay do not establish exact schema-effect parity with the 43-entry production ledger, safe production promotion or hosted staging deployment. Those parity and rollout gates remain open; later production migrations and function deployments were executed separately and are recorded in the production ledger.

### Current-head local integration acceptance — 23 December 2026

The current clean-main GEA branch head `2fca34c310a67c6f1da1f76964bf47a2417b178e` passed both the exact-head PR validation ([run #51307146300](https://github.com/HamUniversal/Einsteinminds/actions/runs/51307146300)) and the complete push validation ([run #51307127427](https://github.com/HamUniversal/Einsteinminds/actions/runs/51307127427)). The latter completed the disposable local Supabase stack, including:

- PostgreSQL 17 schema, RLS, append-only and negative tenant authorization checks.
- Backend-only SECURITY DEFINER RPC ACLs and future function default-privilege regression checks.
- Real local Auth/JWT and Edge Function tests for learner eligibility/consent, withdrawal during Tutor generation, atomic evidence completion and production/preview Agent parity.
- Dual-control tenant provisioning and independent verification, exact scoped role grants, deny-by-default behavior, revocation and append-only audit.
- Institution-specific learner disclosure and assigned educator read, including notice-hash integrity, per-tenant non-correlatable pseudonyms, cross-tenant denial, withdrawal, policy provenance and privacy minimisation.
- Clean shutdown of the disposable Supabase stack.

These synthetic records were created only in the temporary CI database and removed with that disposable stack. This is source-level/local integration acceptance; it is not a hosted staging deployment, not production rollout approval, and does not resolve the incomplete exact 52-migration source parity described above.

### Production GEA foundations — verified 31 December 2026

The production migration ledger contains 45 applied entries. The 43rd is `20261230205831_gea_active_session_guard_v1`; the 44th is `20261230214228_gea_rls_active_session_freeze_v1`; the 45th is `20261231092103_gea_internal_session_freeze_helper_v1`. The service-only `public.gea_is_active_account_session_v1(uuid,uuid)` continues to guard Edge Function routes. The RLS predicate now lives at `gea_internal.gea_request_session_is_active_v1()` as `STABLE SECURITY DEFINER` with an empty `search_path`. The `gea_internal` schema is not exposed through PostgREST; `authenticated` receives only schema USAGE and EXECUTE on that single predicate, while `anon` and `PUBLIC` are denied. The former `public.gea_request_session_is_active_v1()` RPC was removed. All 19 restrictive public-table RLS policies were rebound to the internal helper and independently read back; active-session, closure-hold and revoked-session behavior passed disposable local Auth/JWT/RLS integration.

The seven authenticated GEA/Ask routes listed above were redeployed with the guard and verified ACTIVE, retaining `verify_jwt=true`. The production app source still sets `EM_R42_LEARNING_RECORDS_ENABLED = false` and short-circuits consent polling and learner-record actions. A read-only production count query confirmed zero rows in tenant registry, principal refs, hierarchy links, role grants, learner relationships, consent events, evidence events, assessment sessions and disclosure events.

PRs #207, #209, #210, #211 and #213 are merged; PR #214 reconciles the exact applied ledger version. The final non-empty export-source validation on PR #211 passed 121/121 checks, including the two-owner local Auth snapshot test and a fresh replay of the 52 exact R42 staging SQL sources. The test fixture writes only to a disposable local Supabase stack and is discarded before the independent replay. These results prove source mapping and owner isolation; they do not populate production or mark the export archive complete.

The production closure persistence schema is present, but its release flags remain disabled and no production closure request, outbox item, provider receipt, tombstone or completion receipt exists. The existing encrypted database backup has not been physically restored with Auth, Storage, secrets/configuration and external processors. A complete account export, real deletion workflow and full-platform recovery remain release blockers.

The AWS recovery worker now has a standalone Acceptance execution proof (PR #223, workflow run #23): a temporary session for the reserved synthetic Supabase Auth identity was revoked, a separate short-lived broker JWT assumed the restricted AWS role, and the real Lambda wrote and read back a synthetic S3 tombstone with KMS encryption and COMPLIANCE retention. This does not test the Supabase request/outbox/bridge path or persist a Supabase database receipt; it is not a completed account-deletion receipt or a full restore. No provider calls, Auth deletion or production trigger occurred.

### Production database inventory note

The production application inventory confirms the existing profiles, workspaces, resource catalogue, contribution and curriculum-related tables. GEA tenancy, evidence/consent, disclosure and closure-persistence schema foundations are now deployed. The corresponding tenant and learner data sets remain empty, and the capture flag is false. Presence of schema and authenticated routes is not evidence of live institutional usage, portable learner records or deletion readiness.

### Global Curriculum note

The production curriculum registry is an initial source/metadata and progression foundation, not a complete international K–12 curriculum. The current private metadata inventory includes 18 education-system records, 35 curriculum profiles, 77 source references, 5 outcome records, 12 crosswalk records and 127 progression observations. Source metadata and progression observations are not, by themselves, jurisdiction-approved teaching content. Rights review, educator validation and subject/jurisdiction coverage remain separate curriculum release gates.

## 3. GEA workstreams and acceptance gates

### GEA-0 — Canonical source and deployment parity

**Current state: PRODUCTION GEA FOUNDATIONS DEPLOYED; ORIGINAL 52-SOURCE REPLAY PASSED; FULL PARITY AND PROMOTION REVIEW OPEN**

The 23 December R42 staging source audit recovered and archived all 52 applied SQL statements with exact hashes, and inventoried 15 staging Edge Function bundles. Ten deployed source snapshots and the historical bundle comparisons remain preserved under `supabase/releases/r42-staging-2026-12-23/`. The two historical age-assurance/Auth-callback candidates still require hosted staging round-trip and provider-mode checks; neither is part of the seven production routes listed above. PR #211 later replayed all 52 archived staging SQL files in a fresh local Supabase stack and passed 121/121 checks. The production project has its own exact 45-entry migration ledger, seven guarded authenticated routes and a restrictive internal session-freeze policy across all 19 public RLS tables. Exact staging-to-production schema-effect reconciliation and any further rollout still require review.

Historical source integration record — PR #177 (23 December 2026):

- Adds tenant registry, tenant-authority, learner-relationship and data-flow governance contracts and schemas.
- Adds private tenancy/authority, consent-provenance, disclosure-resolver and assigned-evidence-read SQL modules, plus the three corresponding JWT-authenticated Edge Functions.
- Adds tenant dual-control/ACL and negative authorization tests, adapter tests, and the institution-specific disclosure-to-educator-read local Auth/JWT integration suite.
- Imports the staging account-export preview and staging account-closure request/outbox worker source bundles from their reviewed source branches; these remain staging-only and do not activate learner export or real account deletion.
- Age-assurance/Auth-callback candidate source validation passed on its code head: PR #51319190459 and full disposable local Supabase/Auth/JWT/RLS integration #51319184397 both passed 98/98.
- The final archive/documentation/hash-regression head `a83a2fc63db4ce6693d4f8709120d05e7101237f` was revalidated: [PR validation #51320234829](https://github.com/HamUniversal/Einsteinminds/actions/runs/51320234829) passed 98/98 and [full local Supabase/Auth/JWT/RLS integration #51320221320](https://github.com/HamUniversal/Einsteinminds/actions/runs/51320221320) passed 98/98. These runs validate the candidate source/tests and source-hash records only; hosted staging functions remain on their archived versions.
- Synthetic tenants, operators, principals, learner evidence and disclosure rows existed only in the disposable local CI database. No tenant, operator, principal or learner data was provisioned in hosted staging or production; no migration or function deployment was performed by PR #177.

Acceptance status:

1. [x] Recover all 52 applied staging migration SQL payloads from the staging migration ledger. Preserve exact timestamped version/name, ledger order, Git blob SHA, byte count and character count. The 52 files are in the protected release archive and are deliberately outside deployable migrations.
2. [partial] The exact 52-source chain now passes clean-room replay in disposable local Supabase. Exact blob/schema-effect comparison against the 43-entry production ledger, dependency/duplicate review and production-promotion safety remain open; the staging chain is not copied wholesale into production migrations.
3. [partial] Inventory all 15 deployed staging Edge Functions by version, bundle SHA-256 and `verify_jwt`, and hash-check exact snapshots for changed/untracked deployed files. Seven complete deployed bundles match current branch source; the remaining bundles need separate reconciliation/rollout. The two `verify_jwt=false` routes use explicit alternative request handling: age assurance validates learner Bearer tokens and provider webhook HMAC; the Auth callback is GET-only and redirect-only. Source candidates now remove the stale Netlify origin and preserve bounded PKCE/email-verification parameters, with both candidate suites passing 98/98 PR and 98/98 full local Supabase CI. These candidates are not deployed; real staging PKCE round-trip, provider mode/secrets verification and exact staged parity remain open.
4. [x] PostgreSQL 17 schema/RLS/ACL, local Auth/JWT/Edge Function integration, two-owner non-empty GEA export snapshot, session-revocation/closure-hold denial and 52-source clean-room replay passed on PR #211 (push run #52841481724 and required PR run #52841516597, 121/121 each).
5. [x] Keep production migrations and deployments separate from staging validation. The production 45-entry migration ledger and seven guarded production function deployments are recorded separately; PR #219's 123/123 exact-head CI and subsequent production policy read-back verify the internal RLS helper relocation without creating learner data.

### GEA-1 — Institutional tenancy and authority

**Current state: PRODUCTION BACKEND FOUNDATION DEPLOYED; REAL INSTITUTION ONBOARDING OPEN**

Production contains the private tenancy schema and tenant-authority service, with RLS and service-only access. The `tenant-authority` route is ACTIVE with JWT verification and the request-time session/closure-hold guard. Local tests cover dual-control tenant provisioning, independent verification, exact scoped role grants, denial by default, revocation and session invalidation. Production tenant/principal/grant/relationship registries remain empty. This is not real institution onboarding or proof of a complete educator UI, roster integration or institutional identity-provider flow.

Acceptance requires:

1. An independently verified tenant registry and operator bootstrap with dual control; no unverified self-provisioning.
2. Verified principal-to-tenant role grants with exact learner/resource scope, expiry, revocation and no implicit parent/child membership inheritance.
3. Request-time capability checks and tenant-scoped database predicates on every applicable learner evidence read, write, review, export and administrative route.
4. Negative integration tests proving tenant A cannot read, mutate, disclose, export, or infer tenant B records; unassigned educators receive no evidence; guardian relationship alone confers neither access nor consent.
5. A minimal educator/institution UI and an explicit identity/roster integration plan before any real institution pilot.

No tenant, principal, role grant, hierarchy link or learner relationship may be seeded merely to make a dashboard appear complete.

### GEA-2 — Consent-bound portable learning evidence

**Current state: PRODUCTION SCHEMA AND GUARDED ROUTES DEPLOYED; CAPTURE AND DISCLOSURE HELD**

Production has the learning-evidence and consent ledgers, assessment sessions, Tutor-policy provenance, disclosure events and per-tenant projection/identity-reference schema with RLS. The consent, learner-record, disclosure and assigned-evidence routes are ACTIVE with JWT verification and the shared session guard. Local Auth/JWT tests cover consent withdrawal, evidence lifecycle, per-tenant pseudonymisation, institution-specific disclosure, assigned educator reads, tenant isolation and revoked-session denial. The final non-empty export snapshot test also covers all seven learning/evidence collections for two synthetic owners. Production collections remain empty and `EM_R42_LEARNING_RECORDS_ENABLED` remains `false`; curriculum pack/crosswalk approval and real educator/institution onboarding remain separate gates.

Acceptance requires:

1. Every event has immutable same-learner consent provenance and exact Tutor policy/execution provenance; no inference or fabricated historical backfill.
2. Each disclosure request has a current exact learner/tenant/purpose authority grant and a current accepted notice/policy version. Withdrawal must make subsequent disclosure fail closed.
3. Only released domain packs, educator-reviewed/effective competency crosswalks and approved purpose-policy mappings may enter the canonical Universal Learning Evidence envelope.
4. Validate canonical evidence schema compatibility, source provenance, scope minimization, and no raw Auth UUID, thread ID or assessment attempt key in institution-facing payloads.
5. End-to-end tests cover authorized reads, wrong tenant, wrong learner, unassigned educator, expired/revoked grant, withdrawn consent, missing mapping and unsupported event type.
6. Release the educator-facing UI and audit/export controls only after the server-side path passes.

The 18 existing staging evidence events remain held until they independently satisfy all mapping, consent, provenance and authorization gates. Do not force their projection or create sample institutional records in live environments.

### GEA-3 — Complete account export and deletion lifecycle

**Current state: PRODUCTION SNAPSHOT RPC AND CLOSURE SCHEMA DEPLOYED; USER EXPORT AND DELETION BLOCKED**

The production `account_export_snapshot_v2` RPC is service-role-only and returns owner-scoped GEA arrays, but no production user-facing export endpoint is deployed. PR #211 adds non-empty two-owner local tests for all ten tenant/evidence collections and verifies counterparty identity minimisation. The lifecycle inventory v1.11.0 now marks `tenant_relationships`, `learning_evidence_and_consent` and `auth_identity` source mappings complete using SHA-bound Acceptance evidence; the hosted synthetic Auth identity check passed in run #53296410194. Production collections remain empty and capture remains disabled. 8 required export sources remain incomplete or unverified, including cloud-workspace schema gaps, authenticated device-local workspace/session handoff, runtime logs, external processors and backup coverage. Unscoped browser-wide saved-resource caches and legacy migration archives are explicitly disclosed exclusions because they cannot be safely attributed to the current account. The 22-category archive remains incomplete and `deployable: false`. Production account-closure persistence tables exist, but no production request intake, outbox execution, external processor adapter, verified deletion receipt or Auth hard-delete path is enabled.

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

**Current state: LOGICAL BACKUP AND CLEAN-ROOM SQL REPLAY; FULL PHYSICAL RESTORE UNPROVEN**

The 52 original R42 staging SQL sources pass clean-room replay in disposable local Supabase, and the local restore rehearsal validates database replay semantics only. On 2027-01-03, all 18 active Production Edge Function bundles were retrieved from the provider and archived with their deployed versions, provider bundle SHA-256 values and `verify_jwt` settings in `supabase/releases/production-edge-functions-2027-01-03/`; an automated regression test verifies the three Git-blob-pinned source chunks and their manifest. This closes the previously stale 12-versus-18 source archive gap. The accompanying `environment-references.json` maps all 28 environment-variable references to the exact functions that consume them, without values; automated tests compare the manifest directly against the archived source. This makes secret re-provisioning auditable, but does not recover the credential values or Auth/SMTP/provider configuration. The AWS S3/KMS worker has a synthetic staging-only live Lambda proof (workflow run #23), including S3 read-back, KMS encryption and Object Lock retention. The encrypted Supabase backup remains locked, and no complete isolated physical restore covering database, Auth, Storage, hosting, project settings/secrets, function redeployment, DNS and external dependencies has passed. The Supabase closure worker is not connected to a verified request/outbox/bridge/database-receipt chain.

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

1. **Source reconciliation:** preserve the exact production 43-migration ledger, review remaining staging/production schema-effect differences, and keep the 52-source replay evidence reproducible.
2. **Tenant isolation:** complete real institution onboarding/verification, educator UI and institution-specific negative testing; production data remains empty.
3. **Evidence portability:** complete curriculum/rights/educator approval and explicit consent/release gates before enabling any capture or disclosure; keep unqualified evidence held.
4. **Account lifecycle:** complete the 22-category export and all real deletion/processor receipts under GEA-3.
5. **Recovery:** complete full physical restore including Auth, Storage, secrets/configuration, external processors and tombstone replay.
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
| #144 | Account-closure lifecycle and restore guardrails | Open draft release stack; staging AWS/S3/KMS and local replay evidence do not prove a production outbox bridge, provider receipts or physical restore. No real account deletion. |
| #207 | Isolated GEA export snapshot smoke | Merged; verifies exact synthetic subject binding, all ten GEA arrays and cleanup in Acceptance. Snapshot-only, not non-empty source proof. |
| #209 | GEA active Auth session and closure-hold guard | Merged and deployed; seven protected production routes use the service-only session guard and retain `verify_jwt=true`. |
| #210 | Exact 43-entry production migration ledger | Merged; records Supabase-assigned migration version `20261230205831` and preserves prior 41/42-entry history. |
| #211 | Non-empty owner-scoped GEA export snapshot proof | Merged; 121/121 checks passed with two synthetic owners, all ten collections non-empty, no cross-owner leakage and clean 52-source replay. Production remains empty and export incomplete. |
| #219 | Hide the GEA session-freeze helper from the public API | Merged; 123/123 exact-head checks passed. Production migration `20261231092103` moves the predicate to non-exposed `gea_internal`; all 19 RLS policies were verified, anonymous execution denied, and the SECURITY DEFINER Advisor warning cleared. Leaked-password protection remains the only security warning. |
| #223 | Acceptance synthetic OIDC to AWS recovery worker | Merged; workflow run #23 issued/revoked a synthetic Supabase Auth session, verified restricted broker role assumption, invoked the real Lambda, and verified synthetic S3 write/read-back, KMS encryption and COMPLIANCE Object Lock. No closure operation, outbox item, database receipt, provider call or Auth deletion was created. |
| #234 | Production age-assurance export scope | Merged; live production catalog evidence showed age assurance is staging-only; export count reduced without weakening the remaining owner-data gates. |
| #236 | Acceptance closure request-to-worker identity handoff | Merged and deployed to Acceptance as request function v8 with JWT verification on; forwards the verified synthetic identity token separately. 123/123 checks passed. No integrated closure or completion receipt was created. |
| #237 | Unattributable browser storage export exclusions | Merged; browser-wide caches and legacy unscoped archives are explicitly disclosed as excluded, while authenticated device workspace/session data remain required. 123/123 checks passed; eight other sources remain incomplete. |
| #142 | Production/current-state architecture map | Draft documentation branch; its base predates the 23 Dec UPE merge and needs refresh before use as a canonical current-state record. |
| #41 | Learner-owned learning-record export/deletion | Draft; limited evidence lifecycle operation, not complete account-wide export/deletion. |

The source and deployment state must be reconciled as a dependency chain. Do not merge individual stacked PRs around their base prerequisites or retarget the whole divergent stack to `main` without a reviewed integration plan.

## 6. Non-negotiable safety controls

- Production `EM_R42_LEARNING_RECORDS_ENABLED` stays `false`.
- No production tenant, operator, principal, learner relationship, consent event, evidence event or disclosure decision is seeded for acceptance testing.
- No staging learner event is promoted or disclosed merely because a new route exists.
- No real account is deleted and no provider deletion is claimed without independent evidence.
- Learner account export remains disabled while the 22-category archive is incomplete.
- Further production schema/function deployments must be separate, reviewed and recorded in the exact production migration/source ledger; no Auth deletion, DNS/hosting change or provider-side deletion action is permitted without its separate approved release and evidence.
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

**Until then, Einstein Minds is production-live with UPE enabled and GEA tenancy/evidence backend foundations deployed, while full GEA remains incomplete. Learner capture is off; export, real account deletion, provider receipts and full physical recovery are not launch-ready.**
