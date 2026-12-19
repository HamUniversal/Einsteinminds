# Einstein Minds — Execution Evidence Register
**Audit date:** 19 December 2026  
**Scope:** Read-only production inventory, R42 staging verification, rollback-only synthetic tenant authorization rehearsal, Groq account controls, and remote backup presence check.  
**Production change status:** None made during this audit.

## 1. Exact-head validation
- Repository: `HamUniversal/Einsteinminds`.
- PR: [#144](https://github.com/HamUniversal/Einsteinminds/pull/144), open, draft, unmerged.
- Earlier documentation-inclusive head: `b01dae997e2c5c919f95c05a02dab6b52e01c73b`; run [#1854](https://github.com/HamUniversal/Einsteinminds/actions/runs/50374514866) passed 78/78 steps.
- Prior exact-head validation for the code/test head `6b6957acd9e2f5022a4566818839966b5f97e696`: run [#1860](https://github.com/HamUniversal/Einsteinminds/actions/runs/50449602358) passed 80/80 steps.
- **Latest completed exact-head validation before this evidence update:** documentation head `eef5af0612be35fee3d382e8402d1a29f54dff86`; run [#1861](https://github.com/HamUniversal/Einsteinminds/actions/runs/50456223021) completed successfully with **84/84 workflow steps and zero failed steps**.
- Run #1860 included the corrected tenant-authority fixture dependency, dual-control and tenant-scope authorization test, durable account-closure persistence/restore-quarantine test, and local Auth/JWT/Edge Function/RLS integration. Run #1861 revalidated the current evidence-register update and source stack. These runs validate source and isolated CI fixtures, not a full hosted restore or an end-to-end production learner workflow.
- Run #1860 includes the corrected tenant-authority fixture dependency, dual-control and tenant-scope authorization test, durable account-closure persistence/restore-quarantine test, and local Auth/JWT/Edge Function/RLS integration. It validates source and isolated CI fixtures, not a full hosted restore or an end-to-end production learner workflow.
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
- The owner reports that the Mac-created image `EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg` passed local AES-256 image creation/verification and the included `SHA256SUMS` checks before upload. This local result is owner-reported; it was not rerun here.
- Dropbox confirms the exact image is present and downloadable at `/Einsteiminds Ian/Einsteiminds files/EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg`, MIME type `application/x-apple-diskimage`, size **4,231,168 bytes (4.04 MB)**, server modification time `2026-12-19T06:44:23Z`.
- Dropbox returned content hash `04bcb23f40e4b003ea9d6690497dbd24aa30a0af0c5ccb7c5a4d9e320f5911a5`. This is Dropbox's content-hash value, **not** a SHA-256 checksum of the DMG. The file is downloadable and no direct shared link exists.
- This closes the remote-object-presence gate. A downloaded byte-for-byte comparison against a source-side DMG hash and an independent encrypted-image read-back have not been recorded; do not misstate the Dropbox content hash as a SHA-256 match.
- The backup archive's exact coverage of Supabase database, Auth, Storage object bytes, Edge Function source/configuration, required secrets and infrastructure metadata has not been independently inspected. A script in Dropbox is not the backup archive itself.
- No full isolated restore including database, Auth, Storage bytes, Edge Functions/configuration and required dependencies was performed. No RPO/RTO was measured.
- No independent immutable tombstone sidecar store or KMS integration was verified. The unrelated existing R2 bucket remains out of scope.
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
| Remote backup | Partial — remote object present | Dropbox metadata confirms the exact 4.04 MB DMG is downloadable and records a Dropbox content hash; a DMG SHA-256 comparison/read-back is still outstanding |
| Full Supabase/platform backup | Incomplete | Secure full-scope backup for database, Auth, Storage bytes, functions/configuration, required secrets and infrastructure metadata |
| Full restore | Not run | Isolated full restore, integrity reconciliation, tombstone replay, learner/tenant checks, timed RPO/RTO evidence |
| Production release | Not authorized by this evidence | All release gates pass, rollback plan and fresh backup verified, exact-head approval, deployment and post-deployment checks |

## 9. Owner action and safety boundary
The owner-upload step is complete: Dropbox confirms the DMG at `/Einsteiminds Ian/Einsteiminds files/EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg`. The remaining backup-specific owner verification is a downloaded-copy comparison with a source-side DMG SHA-256, if one was recorded; keep the decryption passphrase separate and never put it in chat. The full platform restore and tombstone-replay tests remain open.

Do not create a new bucket, enable paid storage, accept provider terms, send external deletion requests, delete live accounts, merge the stacked draft architecture branches, enable learner exports, or deploy to production without the relevant specific approval and completed release gates.

## Final determination
**NOT COMPLETE.** Latest exact-head CI #1860 passed 80/80 steps; R42 database-level tenant and closure persistence tests pass; the encrypted DMG is now confirmed present in Dropbox. Institutional application workflows, complete learner export, provider/legal applicability and deletion receipts, independently verified DMG read-back, full platform backup coverage, immutable tombstone sidecar/KMS, and full restore assurance remain unproven or unimplemented. Production was left unchanged.

## 10. Tenant authority CI dependency correction — 19 December 2026

The first run of the new reusable tenant integration test failed because the draft PR's disposable local Supabase setup applied the base institutional tenancy schema but omitted the subsequent `tenant_authority_services.sql` migration. The failure was a missing test dependency (`private.tenant_authority_operators`), not a failed assertion against the hosted staging deployment.

Correction:
- Added the reviewed R42 tenant-authority services SQL source to this combined architecture branch.
- Updated `.github/workflows/validate-release.yml` to apply that migration immediately after the base institutional tenancy migration in the disposable local stack.
- The test remains rollback-only and creates no production or hosted-staging data.
- A fresh exact-head validation is required; until it succeeds, the new CI integration test is not marked passed.


## 11. Updated provider and remote-backup evidence — 19 December 2026

### Cloudflare signed-in account audit — 19 December 2026
- Account plan: **Workers Free**; Observability plan: **Free**, with an explicit **7-day retention** label and 0.5 GB/day ingestion limit. Today's account usage showed 0/100,000 requests and 0/10,000 Workers AI neurons; the Workers AI dashboard showed no model usage in any inspected time range.
- AI Gateway had no configured endpoints. No Logpush jobs or OpenTelemetry destinations were configured. The Observability settings page listed an “Agent traces” dataset, but sampling, destination and overrides were all blank/unconfigured.
- Two Workers were inspected: `winter-lab-9f58` (last deployed 14 September 2026) and `restless-queen-0c0b` (last deployed 13 September 2026). Both were static-assets-only, with no runtime code, variables/secrets, bindings, AI binding, custom domains/routes, or configured cache. Workers Logs and Workers Traces were disabled on both.
- These two Workers are not active Einstein Minds AI tutor/provider routes and cannot execute runtime inference in their observed state. This does not prove that all Cloudflare CDN, DNS, account security or website request processing is absent; it only establishes the inspected Workers are not the current AI runtime.
- The Cloudflare account did not expose an explicit Self-Serve Agreement acceptance record, DPA version/effective/acceptance details or legal customer entity. A banner announced revised agreement/privacy terms effective **15 January 2027**; that future effective date is not proof of acceptance or current applicability.
- One R2 bucket named `ham-designstudio-files` was visible, but it was not bound to either inspected Worker. The owner has stated Einstein Minds does not use this bucket; it remains unrelated and must not be treated as a backup or restore target.
- No settings were changed, terms accepted, inference triggered or data transmitted during the audit. Keep Cloudflare legal-entity/DPA applicability and any non-Worker telemetry processing as open evidence items.
### Dropbox encrypted-image object
The Dropbox search, file metadata lookup and download-link metadata lookup on 19 December 2026 independently confirmed the DMG object path, MIME type, byte size, server timestamp, downloadable status and Dropbox content hash as recorded in §7. A path-specific shared-link listing returned no direct shared link. The Dropbox content hash must not be represented as SHA-256. No restore, decryption, or byte-for-byte source comparison was performed here.

### Owner-approved policy decisions
The machine-readable lifecycle register `governance/account-closure-lifecycle-decisions-v1.json` v1.1 reports `status: approved` and `approvalState: approved`; all **9 of 9** policy decisions are individually marked approved by the account owner on 16 December 2026. This closes the owner policy-decision gate. It does not close technical implementation, provider deletion or legal-entity applicability gates; each decision's implementation status remains separately tracked and several remain pending or blocked.

### Latest validation
Run #1861 validated PR #144 documentation head `eef5af0612be35fee3d382e8402d1a29f54dff86` and passed **84/84 steps**. The Cloudflare read-only audit was performed afterward and is documented above; a fresh exact-head validation is required for this current evidence-register update. PR #144 remains open, draft, unmerged, and stacked on PR #116. No production code was deployed.