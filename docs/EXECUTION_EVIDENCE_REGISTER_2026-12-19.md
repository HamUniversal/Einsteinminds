# Einstein Minds — Execution Evidence Register
**Audit date:** 19 December 2026  
**Scope:** Read-only production inventory, R42 staging verification, rollback-only synthetic tenant authorization rehearsal, Groq account controls, and remote backup presence check.  
**Production change status:** None made during this audit.

## 1. Exact-head validation
- Repository: `HamUniversal/Einsteinminds`.
- PR: [#144](https://github.com/HamUniversal/Einsteinminds/pull/144), open, draft, unmerged.
- Tested PR head: `b01dae997e2c5c919f95c05a02dab6b52e01c73b`.
- GitHub Actions run [#1854](https://github.com/HamUniversal/Einsteinminds/actions/runs/50374514866): completed successfully, 78/78 workflow steps, zero failed steps.
- CI validates the tested source, disposable local Supabase/PostgreSQL, synthetic account-export contracts, closure persistence/quarantine and Auth/JWT/RLS integration. It is not a full hosted restore or an end-to-end production learner workflow.

## 2. Production and R42 database boundary
Read-only checks against the two Supabase projects found:
- Production project `fxxjainrhtdezyzbqynn`: PostgreSQL 17.11; no private tenant tables or account-closure private tables; none of the inspected public tenant/evidence tables exist there.
- R42 staging project `ndbqwonnbxhrcgzhnulb`: PostgreSQL 17.12; tenant authority/evidence and account-closure foundations exist.
- No production migration, table, row, Edge Function, setting, payment, learner record, or account was changed by this audit.

R42 staging inventory:
- Six private tenant/evidence projection tables were observed with RLS enabled: `learning_evidence_tenant_event_refs`, `tenant_authority_events`, `tenant_authority_operators`, `tenant_hierarchy_links`, `tenant_registry`, and `tenant_role_grants`.
- Tenant authority functions observed: provisioning, independent verification, role-grant issue/revoke, capability authorization, assigned-evidence source resolution, plus disclosure notice/status/decision functions.
- Tenant authority functions use an empty pinned search path and are SECURITY INVOKER.
- The 22 account-closure disposition categories are seeded. Closure operations and outbox remain empty.
- The 18 existing `public.learning_evidence_events` remain held and were not changed.
- No real tenant, institution membership, role grant, learner pseudonym, educator assignment, disclosure, curriculum pack or competency crosswalk was created.

## 3. Rollback-only synthetic tenant authorization rehearsal
A transaction-only test was executed against the real R42 staging database functions. It created five synthetic Auth users and two synthetic operator records inside one transaction, then rolled back.

The test asserted:
1. Two synthetic institutions can be provisioned into the pending-verification state.
2. The provisioning operator cannot verify their own institution; the function returns `dual_control_required`.
3. A different authorized operator can verify each institution.
4. Synthetic learners receive active tenant-scoped grants only for their own institution.
5. Both cross-tenant attempts are denied.
6. An educator grant for the `learner:syn-a` reference permits that reference and denies `learner:syn-b`.
7. Revoking the learner's grant causes the subsequent authorization check to deny access.

The transaction completed without assertion errors. A subsequent read-only query confirmed zero synthetic Auth users, institutions, role grants, or synthetic operators persisted. This validates database-level RPC behavior under the tested synthetic cases only. It does not prove that every application route, storage path, realtime channel, cache, or background worker is tenant-isolated, and it does not create an institution onboarding UI.

## 4. Staged Edge Function inventory
R42 staging has active, JWT-verified functions for `tenant-authority`, `tenant-learning-evidence`, `learning-evidence-disclosure`, and `account-export-preview`, among other staging functions. The account-export preview remains a staging-only gated preview; its runtime enablement flag was not read in this audit. It must not be exposed to learners or promoted to production until all export gates pass.

Production Edge Function inventory remains unchanged and does not include the staged tenant/evidence or account-closure request/restore functions. The account-wide export remains incomplete and non-deployable.

## 5. Account closure and restore quarantine
The R42 migration `20261218193846 r42_account_closure_persistence_v1` is staging-only. The existing 78-step CI run and prior rollback-only SQL integration test cover the persistence, immutability, idempotency, outbox lease, closure gate, and restore-quarantine/replay gate behavior.

Still not implemented or verified:
- Public authenticated account-closure request/administration interface.
- Actual account activity freeze and session/token revocation.
- Production-grade first-party deletion adapters.
- Provider deletion workers and actual provider acknowledgements.
- External encrypted immutable tombstone object storage and KMS/key lifecycle.
- Sidecar upload and independent read-back verification.
- Backup-expiry feed and complete backup inventory integration.
- Restore-time hook that imports and replays tombstones against a real isolated platform restore.
- Final real-world per-category closure receipts.

No real account closure, Auth deletion, payment cancellation/refund, provider deletion request, or production restore was performed.

## 6. Groq account-level data controls
A read-only signed-in console audit observed the active Groq organization labelled `Personal`:
- Global ZDR: enabled. The console states this overrides API-specific data-control settings and prevents input/output logging.
- Batch: off.
- Fine-tuning and LoRA storage: off.
- Two Canopy Labs Orpheus model entries show “Acceptance Required”; the production repository search found no references to those model IDs on its default branch.
- The console did not display an account-specific signed DPA acceptance record or a company legal-entity name.

The published Groq DPA/Services Agreement framework and effective date are documented separately in the PR evidence. Do not treat the public DPA alone as proof that a particular legal entity or offline agreement governs the production account. The DPA's deletion/backup exceptions and retention period must be represented accurately; ZDR does not erase billing/account metadata, abuse-control records, or backups.

The production API key-to-organization binding and the exact Einstein Minds contracting-entity identity/effective date are not independently evidenced in this audit. No model terms were accepted and no Groq data-control setting was changed.

## 7. Backup and remote-copy status
- Hostinger previously listed a 18 December manual snapshot containing a 265,679,587-byte website archive and two Hostinger-managed database snapshots. This does not cover the Supabase-managed database, Auth, Storage object bytes, Edge Function configuration/source, secrets, provider configuration, or DNS/hosting state in a full recoverable form.
- The owner-reported encrypted image is named `EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg`.
- A current exact-name Dropbox search returned zero results.
- Current listing of `/Einsteinminds Ian/Einsteiminds files/` contains only `EinsteinMinds-Create-Encrypted-Offsite-Copy.sh` (2,087 bytes) and `EinsteinMinds-Supabase-Production-Backup 1.sh` (3,945 bytes). The encrypted image is not present in this folder.
- Therefore, remote sync/read-back of the owner-reported image is not verified. A script in Dropbox is not a backup archive.
- The existing backup script intentionally omits some managed platform components; it is not by itself a full-platform backup.
- No full isolated restore including database, Auth, Storage bytes, Edge Functions/configuration and required dependencies was performed. No RPO/RTO was measured.
- No independent immutable tombstone sidecar store or KMS integration was verified. The unrelated existing R2 bucket remains out of scope.

## 8. Mandatory remaining gates
| Gate | Current state | Evidence required to close |
|---|---|---|
| Institution onboarding and application integration | Incomplete | End-to-end UI/API flows plus authorization tests across every relevant application route, storage, cache, realtime and worker path |
| Unified learner evidence | Partial foundation | Populated, governed mappings and synthetic end-to-end educator/learner evidence and disclosure workflows |
| Complete learner/account export | Incomplete; non-deployable | All source categories implemented, reconciled, integrity checked and independently tested; learner feature remains disabled until then |
| Account closure/deletion | Partial persistence foundation | Request/freeze/revoke workflow, first-party adapters, provider receipts, sidecar storage/read-back, all-category reconciliation |
| Provider legal coverage | Partial | Production key/organization binding and exact legal entity/agreement applicability, including any offline agreement, verified |
| Provider deletion | Not proven | Actual authorized vendor deletion completion receipts or documented, approved retention exceptions |
| Remote backup | Not proven | Owner uploads the encrypted archive; remote object metadata, size and SHA-256/read-back are verified |
| Full Supabase/platform backup | Incomplete | Secure full-scope backup for database, Auth, Storage bytes, functions/configuration, required secrets and infrastructure metadata |
| Full restore | Not run | Isolated full restore, integrity reconciliation, tombstone replay, learner/tenant checks, timed RPO/RTO evidence |
| Production release | Not authorized by this evidence | All release gates pass, rollback plan and fresh backup verified, exact-head approval, deployment and post-deployment checks |

## 9. Owner action and safety boundary
The immediate external action needed for remote-backup proof is to upload `EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg` from the owner's Mac to `/Einsteinminds Ian/Einsteiminds files/`. After upload, verify the exact file's Dropbox metadata and retrieve/read back the bytes or independently hash a downloaded copy.

Do not create a new bucket, enable paid storage, accept provider terms, send external deletion requests, delete live accounts, merge the stacked draft architecture branches, enable learner exports, or deploy to production without the relevant specific approval and completed release gates.

## Final determination
**NOT COMPLETE.** CI and selected staging authorization/persistence controls pass, but institutional application workflows, complete learner export, real deletion/provider receipts, full remote backup, and full restore assurance remain unproven or unimplemented. Production was left unchanged.

## 10. Tenant authority CI dependency correction — 19 December 2026

The first run of the new reusable tenant integration test failed because the draft PR's disposable local Supabase setup applied the base institutional tenancy schema but omitted the subsequent `tenant_authority_services.sql` migration. The failure was a missing test dependency (`private.tenant_authority_operators`), not a failed assertion against the hosted staging deployment.

Correction:
- Added the reviewed R42 tenant-authority services SQL source to this combined architecture branch.
- Updated `.github/workflows/validate-release.yml` to apply that migration immediately after the base institutional tenancy migration in the disposable local stack.
- The test remains rollback-only and creates no production or hosted-staging data.
- A fresh exact-head validation is required; until it succeeds, the new CI integration test is not marked passed.
