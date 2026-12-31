# Einstein Minds — Execution Evidence Register
**Audit date:** 19 December 2026  
**Scope:** Read-only production inventory, R42 staging verification, rollback-only synthetic tenant authorization rehearsal, Groq account controls, remote encrypted backup verification, and sanitized isolated application-data restore rehearsal.  
**Production change status:** None made during this audit.

## 1. Exact-head validation
- Repository: `HamUniversal/Einsteinminds`.
- PR [#144](https://github.com/HamUniversal/Einsteinminds/pull/144) remains open, draft, unmerged, and stacked on PR #116.
- Commit `6b6957acd9e2f5022a4566818839966b5f97e696`: run [#1860](https://github.com/HamUniversal/Einsteinminds/actions/runs/50449602358) passed 80/80 workflow steps, including corrected tenant-authority fixtures, tenant dual-control/scope/revocation, account-closure persistence/restore quarantine, and local Auth/JWT/Edge Function/RLS integration.
- Commit `eef5af0612be35fee3d382e8402d1a29f54dff86`: run [#1861](https://github.com/HamUniversal/Einsteinminds/actions/runs/50456223021) passed 84/84 workflow steps.
- Evidence-register commit `9a77271b85a7867e04c391e633a4f25d3ca015ff`: run [#1863](https://github.com/HamUniversal/Einsteinminds/actions/runs/50456965804) completed successfully, **84/84 workflow steps, zero failures**.
- Exact current PR head `960af7909568dc24d62dca221af129ec6300eac3`: run [#1866](https://github.com/HamUniversal/Einsteinminds/actions/runs/50459219219) completed successfully, **84/84 workflow steps, zero failures**. PR #144 remains open/draft/unmerged.
- These are source/CI-fixture validations, not a full hosted-platform restore, a production migration, or an end-to-end production learner workflow.
## 2. Production and R42 database boundary
Read-only checks against the two Supabase projects on 19 December 2026 found:
- Production project `fxxjainrhtdezyzbqynn`: ACTIVE_HEALTHY, PostgreSQL 17.11 in `us-west-2`. The 17 inventoried application tables all have RLS enabled. Exact aggregate counts: 4 Auth users, 4 profiles, 4 user workspaces, 19,583 resources, 23,823 category placements, 0 Supabase Storage buckets, and 0 Storage objects.
- Production has **zero** private tenant-authority/learning-evidence tables and **zero** private account-closure tables. The production migration list contains only the existing 15 app migrations through 21 November 2026; the R42 tenant, learner-evidence, account-export and account-closure migrations are not deployed to production.
- Current production Edge Function inventory has 10 active functions. `agent` v90 and `agent-tutor-preview` v78 are JWT-verified and report the same deployed bundle SHA-256 `50bfc40b287e5bb193d89551a83c746dfba2cd80d1dd4834f7bd1e5050ca40c4`. `admin-diagnostics` v18 is active with JWT verification. No R42 tenant, account-export-preview or account-closure request/restore function is deployed to production.
- R42 staging project `ndbqwonnbxhrcgzhnulb`: ACTIVE_HEALTHY, PostgreSQL 17.12 in `us-west-1`. Tenant authority/evidence, account-export preview and account-closure foundations are present. The 22 closure categories are seeded; operational closure tables are empty.
- Exact aggregate counts from R42 staging: 18 `public.learning_evidence_events`, 10 `public.learning_assessment_sessions`, 1 `public.learning_record_consent_events`, 1 `private.tenant_authority_events`, 0 tenant registry rows, 0 tenant role grants, and 22 closure categories. Account-closure operations, events, dispositions, outbox items, backup snapshots, tombstone sidecars, completion receipts, restore quarantines and tombstone-replay records are all **zero**.
- The R42 `tenant-authority`, `tenant-learning-evidence`, `learning-evidence-disclosure` and `account-export-preview` functions are staging-only and JWT verified. The learner export preview remains incomplete and non-deployable.
- No production migration, table, row, Edge Function, setting, payment, learner record or account was changed during these checks. Aggregate counts were queried; no user row contents were read.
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

## 4. Production and staging Edge Function source inventory
R42 staging has active, JWT-verified functions for `tenant-authority` v1, `tenant-learning-evidence` v1, `learning-evidence-disclosure` v1, and `account-export-preview` v3, among other staging functions. The account-export preview remains a staging-only gated preview; its runtime enablement flag was not read in this audit. It must not be exposed to learners or promoted to production until all export gates pass.

Production has 10 active Edge Functions. A read-only source comparison on 19 December 2026 confirms that all 10 deployed `index.ts` entrypoints are byte-for-byte identical to the corresponding tracked files on GitHub `main`.
- Production `agent` v90 and `agent-tutor-preview` v78 are JWT-verified, share deployed bundle hash `50bfc40b287e5bb193d89551a83c746dfba2cd80d1dd4834f7bd1e5050ca40c4`, and have an identical entrypoint to `main`.
- All eight shared source modules used by the AI entrypoint (`tutor-interaction`, `admin-auth`, `einstein-gpu`, `einstein-gpu-benchmark-r2`, `learning-evidence`, `provider-resilience`, `ai-provider-url`, and `math-integrity`) were also byte-for-byte identical to GitHub `main`.
- This closes recoverability of the inspected deployed function source code through GitHub. It does not recover environment secret values, per-function runtime configuration outside source, provider account controls, or Auth configuration.
- Production does not include the staged tenant/evidence, account-export-preview, or account-closure request/restore functions. Learner export remains incomplete and non-deployable.
## 5. Account closure and restore quarantine
The R42 migration `20261218193846 r42_account_closure_persistence_v1` is staging-only. The latest CI validation (#1863, 84/84 passed) and rollback-only staging test cover persistence, immutability, idempotency, outbox lease, closure gate, restore-quarantine/replay gate behavior and tenant authorization fixture behavior.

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
A read-only Groq console audit, together with the owner's explicit confirmation that the audited `Personal` organization is the same account used for Einstein Minds production, establishes the following account-level settings:
- Global ZDR: **enabled**; inference ZDR: **enabled**. The console states Global ZDR overrides API-specific data-control settings and prevents input/output logging.
- Batch/file persistence: **off**. Fine-tuning/LoRA storage: **off**.
- Usage metadata remains retained; ZDR is not zero-metadata and does not establish deletion of billing/account metadata, abuse/security records, or protected backups.
- Two Canopy Labs Orpheus model entries display “Acceptance Required”; the production repository search found no references to those model IDs on its default branch. No such terms were accepted.

Groq's public Services Agreement says use of Cloud Services constitutes acceptance unless a separately signed offline variant governs; the DPA is incorporated by reference and its Annex I treats electronic Services Agreement acceptance as the customer's DPA signature. The published DPA is dated 15 October 2025. Its deletion clause permits a period of up to 180 days after the relevant request/termination and includes legal-retention and isolated/protected-backup exceptions. These clauses describe the public framework, not proof of the precise customer entity.

The owner-confirmed production-account linkage and console account settings reduce the previous gap. The exact customer legal name/domicile, the corresponding Groq contracting party, the exact effective date, and whether an offline agreement exists remain unverified because the console identifies the organization only as `Personal`. No provider deletion request or completion receipt exists. No Groq setting or legal term was changed.
## 7. Backup and remote-copy status
- The Supabase organization `Einstein Minds` is confirmed on the **Free** plan. Supabase's current backup documentation states that automatic daily database backups are provided for Pro, Team and Enterprise projects; Free projects should regularly export via CLI and maintain off-site backups. See [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups).
- Hostinger previously listed a 18 December manual snapshot containing a 265,679,587-byte website archive and two Hostinger-managed database snapshots. This does not cover the Supabase-managed database, Auth, Storage object bytes, Edge Function configuration/source, secrets, provider configuration, or DNS/hosting state in a full recoverable form.
- The owner reports that the Mac-created image `EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg` passed local AES-256 image creation/verification and the included `SHA256SUMS` checks before upload. This local result is owner-reported; it was not rerun here.
- Dropbox confirms the exact image is present and downloadable at `/Einsteiminds Ian/Einsteiminds files/EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg`, MIME type `application/x-apple-diskimage`, size **4,231,168 bytes (4.04 MB)**, server modification time `2026-12-19T06:44:23Z`.
- Dropbox returned content hash `04bcb23f40e4b003ea9d6690497dbd24aa30a0af0c5ccb7c5a4d9e320f5911a5`. This is Dropbox's content-hash value, **not** a SHA-256 checksum of the DMG. The file is downloadable and no direct shared link exists.
- A direct binary read-back was attempted but this workspace has no network route to Dropbox's temporary download host. Therefore no independent local byte count, DMG structure verification, decryption, or source-side SHA-256 comparison has been completed here. Remote-object presence and Dropbox-side hash metadata are verified; file-content integrity against the local original remains open.
- **Backup-scope correction from the local restore rehearsal:** `BACKUP_SCOPE.txt` says Auth-managed data is excluded, but `data.sql` actually contains **163 Auth-managed rows**, including 4 `auth.users`, 4 `auth.identities`, 14 `auth.mfa_amr_claims`, 14 `auth.sessions`, and 127 `auth.refresh_tokens`. The dump contains Auth data rows but not the managed Auth schema DDL or complete Auth runtime/provider configuration; this is only a partial Auth data capture, not a recoverable Auth service backup. Treat the encrypted DMG as containing sensitive production authentication material (including password-hash and token records). The scope note is inaccurate and needs correction in the backup-generation process.
- `data.sql` contains zero Storage data rows. Production was separately observed with 0 Storage buckets and 0 objects. Storage object bytes and complete Storage service configuration are not backed up. The archive also omits Edge Function runtime configuration, project secrets, Auth provider settings, DNS, and Hostinger files. This is **not** a full-platform backup.
- Production currently has 4 Auth users and 0 Supabase Storage buckets/objects. Contrary to the scope note, the supplied `data.sql` does contain those four user rows plus other Auth-managed records, including identities, sessions and refresh tokens; however, the managed Auth schema/runtime configuration is not captured, so this does not constitute a full recoverable Auth backup. Storage data rows are zero, and Supabase database backups do not include Storage object bytes. Zero current Storage objects reduces the current data-copy workload but does not recover missing service configuration.
- All 10 current production Edge Function entrypoints and the eight shared AI-function modules have been compared against GitHub `main` and match byte-for-byte (see §4). Therefore deployed function source is recoverable from version control; runtime secrets/configuration and provider settings are not captured in the DMG.
- No full isolated restore including database, Auth, Storage bytes, Edge Functions/configuration and required dependencies was performed. No RPO/RTO was measured.
- No independent immutable tombstone sidecar store or KMS integration was verified. The unrelated R2 bucket remains out of scope.
## 8. Mandatory remaining gates
| Gate | Current state | Evidence required to close |
|---|---|---|
| Institution onboarding and application integration | Incomplete | End-to-end UI/API flows plus authorization tests across every relevant application route, storage, cache, realtime and worker path |
| Unified learner evidence | Partial foundation | Populated, governed mappings and synthetic end-to-end educator/learner evidence and disclosure workflows |
| Complete learner/account export | Incomplete; non-deployable | All source categories implemented, reconciled, integrity checked and independently tested; learner feature remains disabled until then |
| Account closure/deletion | Partial persistence foundation | Request/freeze/revoke workflow, first-party adapters, provider receipts, sidecar storage/read-back, all-category reconciliation |
| Provider legal coverage | Partial | Groq account linkage and ZDR controls are owner-confirmed; exact customer legal identity/domicile, contracting party/effective date/offline variant and Cloudflare DPA applicability still need evidence |
| Provider deletion | Not proven | Actual authorized vendor deletion completion receipts or documented, approved retention exceptions |
| Remote backup | Partial — remote object present | Dropbox metadata confirms the exact 4.04 MB DMG is downloadable and records a Dropbox content hash; a DMG SHA-256 comparison/read-back is still outstanding |
| Full Supabase/platform backup | Incomplete | Secure full-scope backup for database, Auth, Storage bytes, functions/configuration, required secrets and infrastructure metadata |
| Full restore | Partial — sanitized application-data restore rehearsal passed; full-platform restore not run | Full-scope isolated restore, Auth/Storage/config recovery, integrity reconciliation, tombstone replay, learner/tenant checks, timed RPO/RTO evidence |
| Production release | Not authorized by this evidence | All release gates pass, rollback plan and fresh backup verified, exact-head approval, deployment and post-deployment checks |

## 9. Owner action and safety boundary
The owner-upload step is complete: Dropbox confirms the DMG at `/Einsteiminds Ian/Einsteiminds files/EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg`. The remaining backup-specific owner verification is a downloaded-copy comparison with a source-side DMG SHA-256, if one was recorded; keep the decryption passphrase separate and never put it in chat. The full platform restore and tombstone-replay tests remain open.

Do not create a new bucket, enable paid storage, accept provider terms, send external deletion requests, delete live accounts, merge the stacked draft architecture branches, enable learner exports, or deploy to production without the relevant specific approval and completed release gates.

## Final determination
**NOT COMPLETE.** The nine policy decisions are approved; Groq global/inference ZDR and persistence controls are verified; a replacement encrypted DMG has passed local integrity and read-only file comparison and its Dropbox content hash matches the local calculation; production/staging boundaries and exact table counts are verified; exact-head CI has passed; and a sanitized isolated application-data restore rehearsal now passes with all 17 restored application tables under RLS. The source dump's Auth scope note was inaccurate: it contains 163 Auth-managed data rows, but not the managed Auth schema/runtime configuration; the sanitized restore excluded all of those rows and used four locked synthetic placeholders. This is not a full-platform backup or restore. Institutional application workflows, learner export, provider legal identity/applicability and deletion receipts remain open; tombstone sidecar/KMS and full tombstone replay are not implemented. Production was left unchanged.

## 10. Tenant authority CI dependency correction — 19 December 2026

The first run of the new reusable tenant integration test failed because the draft PR's disposable local Supabase setup applied the base institutional tenancy schema but omitted the subsequent `tenant_authority_services.sql` migration. The failure was a missing test dependency (`private.tenant_authority_operators`), not a failed assertion against the hosted staging deployment.

Correction:
- Added the reviewed R42 tenant-authority services SQL source to this combined architecture branch.
- Updated `.github/workflows/validate-release.yml` to apply that migration immediately after the base institutional tenancy migration in the disposable local stack.
- The rollback-only tenant integration test now passes in the subsequent exact-head validation. No production or hosted-staging test data was created.
## 11. Updated provider and remote-backup evidence — 19 December 2026

### Cloudflare signed-in account audit — 19 December 2026
- Account plan: **Workers Free**; Observability plan: **Free**, with an explicit **7-day retention** label and 0.5 GB/day ingestion limit. Today's account usage showed 0/100,000 requests and 0/10,000 Workers AI neurons; the Workers AI dashboard showed no model usage in any inspected time range.
- AI Gateway had no configured endpoints. No Logpush jobs or OpenTelemetry destinations were configured. The Observability settings page listed an “Agent traces” dataset, but sampling, destination and overrides were all blank/unconfigured.
- Two Workers were inspected: `winter-lab-9f58` (last deployed 14 September 2026) and `restless-queen-0c0b` (last deployed 13 September 2026). Both were static-assets-only, with no runtime code, variables/secrets, bindings, AI binding, custom domains/routes, or configured cache. Workers Logs and Workers Traces were disabled on both.
- These two Workers are not active Einstein Minds AI tutor/provider routes and cannot execute runtime inference in their observed state. This does not prove that all Cloudflare CDN, DNS, account security or website request processing is absent; it only establishes the inspected Workers are not the current AI runtime.
- The Cloudflare account did not expose an explicit Self-Serve Agreement acceptance record, DPA version/effective/acceptance details or legal customer entity. A banner announced revised agreement/privacy terms effective **15 January 2027**; that future effective date is not proof of acceptance or current applicability.
- One R2 bucket named `ham-designstudio-files` was visible, but it was not bound to either inspected Worker. The owner has stated Einstein Minds does not use this bucket; it remains unrelated and must not be treated as a backup or restore target.
- No settings were changed, terms accepted, inference triggered or data transmitted during the audit. Keep Cloudflare legal-entity/DPA applicability and any non-Worker telemetry processing as open evidence items.

### Current Supabase tier and backup boundaries
The organization is on the Free plan; Supabase docs say daily automatic backups are for Pro, Team and Enterprise. The current manual CLI dump is therefore the database backup path. Supabase database backups do not include Storage object bytes; production currently has zero Storage buckets/objects. The existing script's `BACKUP_SCOPE.txt` incorrectly claims Auth-managed data is excluded: the actual `data.sql` has 163 Auth-managed rows, but no managed Auth schema DDL or complete runtime configuration. The sanitized rehearsal filtered all Auth/Storage COPY rows; Edge Function source/config, secrets, provider and DNS/Hostinger configuration remain outside this dump.

### Deployed Edge Function source parity
All 10 active production Edge Function entrypoints were fetched read-only and compared byte-for-byte with GitHub `main`; all matched. The AI entrypoint and its eight shared modules also matched, with `agent` v90 and `agent-tutor-preview` v78 sharing the same bundle hash. Runtime secrets/configuration and external provider account controls remain outside GitHub source parity.

### Dropbox encrypted-image object
The Dropbox search, file metadata lookup and download-link metadata lookup on 19 December 2026 independently confirmed the DMG object path, MIME type, byte size, server timestamp, downloadable status and Dropbox content hash as recorded in §7. A path-specific shared-link listing returned no direct shared link. The Dropbox content hash must not be represented as SHA-256. The current workspace could not retrieve bytes from Dropbox's temporary download host, so no independent local hash or decryption was completed.

### Owner-approved policy decisions
The machine-readable lifecycle register `governance/account-closure-lifecycle-decisions-v1.json` v1.1 reports `status: approved` and `approvalState: approved`; all **9 of 9** policy decisions are individually marked approved by the account owner on 16 December 2026. This closes the owner policy-decision gate. It does not close technical implementation, provider deletion or legal-entity applicability gates; each decision's implementation status remains separately tracked and several remain pending or blocked.

### Latest validation
Run #1863 validated the previous evidence-register head `9a77271b85a7867e04c391e633a4f25d3ca015ff` and passed **84/84 steps**. A fresh exact-head validation is required for this new inventory update. PR #144 remains open, draft, unmerged, and stacked on PR #116. No production code was deployed.

## 12. Replacement recovery DMG and Dropbox byte-match — 19 December 2026

The owner could not locate the passphrase for the first encrypted DMG. The original locked image was preserved. A replacement AES-256 image was created from the original backup folder using a new password stored by the owner.

Owner-provided macOS terminal evidence:
- hdiutil verify reported the replacement image checksum VALID.
- The replacement image mounted read-only; diff -qr reported no file differences against the original source folder; the image was ejected successfully.
- Local recovery image: ~/Downloads/EinsteinMinds-Production-20261218T172344Z-Encrypted-RECOVERY.dmg.
- Local SHA-256: d19832426881e3850f6a24668c36ce094c202d60b89cd19a77453cb930d2233a.
- Source-folder inventory: data.sql 22,250,140 bytes; roles.sql 297 bytes; schema.sql 54,702 bytes; SHA256SUMS 311 bytes; BACKUP_SCOPE.txt 583 bytes.

Dropbox metadata confirms the replacement image at /Einsteinminds Ian/Einsteiminds files/EinsteinMinds-Production-20261218T172344Z-Encrypted-RECOVERY.dmg, size 4,231,168 bytes, MIME application/x-apple-diskimage, server modification time 2026-12-19T08:52:22Z. Dropbox content hash: ae86948dc7e571fa64ff88ba82c5d57431f10385f7138c7a453abee561ac3685.

The owner computed Dropbox's content-hash algorithm locally. The computed local Dropbox content hash exactly matched Dropbox's metadata value. This establishes that the uploaded remote object is byte-for-byte identical to the local recovery image. The Dropbox content hash is distinct from the local SHA-256.

The verified image contains the five listed backup files. Its `data.sql` includes 163 Auth-managed rows (4 users, 4 identities, 14 MFA AMR claims, 14 sessions and 127 refresh-token rows), despite the inaccurate `BACKUP_SCOPE.txt` exclusion statement. It does not contain the managed Auth schema DDL or complete Auth runtime/provider configuration. It contains zero Storage data rows and no Storage object bytes. Project secrets, Edge Function runtime configuration, DNS and Hostinger files are also absent. Treat this encrypted image as containing sensitive authentication records. A sanitized application-data import has now been completed in an isolated local stack; see §13. This remains a partial database restore, not a full platform restore.

The exact current PR head 960af7909568dc24d62dca221af129ec6300eac3 passed workflow run #1866, 84/84 steps with zero failures. That run validated the previous evidence-register revision; this updated register requires a fresh exact-head workflow run.

## 13. Sanitized isolated application-data restore rehearsal — 19 December 2026

A local Supabase CLI 3.7.0 experimental stack was started specifically for this rehearsal using Docker with database and Auth only. Both services reported healthy/eager. The database container's published endpoint was bound to localhost. REST, Realtime, Storage, Functions, Studio, Mail, Analytics and Pooler capabilities were excluded; no production or hosted-staging project was contacted or modified.

### Source backup and sanitization
- The four source backup files in `~/Einsteinminds-backups/20261218T172344Z` passed `shasum -a 256 -c SHA256SUMS` immediately before preparation/import: `roles.sql`, `schema.sql`, `data.sql` and `BACKUP_SCOPE.txt` all returned **OK**.
- A separate sanitized SQL file was created in the local rehearsal work directory. All Auth and Storage COPY data was excluded. The source dump's four Auth user UUIDs were retained locally only to create four synthetic foreign-key placeholders; the IDs were not included in the evidence register.
- Four local-only placeholders were inserted with no email, no encrypted password, no identity, deleted status, an infinite ban and anonymous status. They are not usable production accounts. The original source dump and encrypted DMG were not modified.
- The original `roles.sql` was not imported because the local Supabase stack already supplies its managed roles.

### Import and verification
The application `schema.sql`, the four synthetic placeholders and sanitized application data were imported into the clean local PostgreSQL 17.12 database using one `psql --single-transaction` invocation. The import returned **RESTORE_IMPORT=SUCCESS**.

Read-only verification returned:
- **17/17** application tables present: 16 in `public`, 1 in `private`.
- **17/17** application tables have RLS enabled.
- **30** application RLS policies.
- **21** application foreign keys, **0** unvalidated.
- Restored row counts: 4 profiles; 19,583 resources; 24 resource categories; 23,823 resource-category links; 24,362 resource sources; 3 outbound events; 4 user workspaces; and 1 private `ask_usage_daily` row.
- Auth: 4 local synthetic placeholders, all 4 satisfying the locked-placeholder checks; 0 imported identities, 0 sessions and 0 refresh tokens.
- The final table-presence/RLS check passed for all 17 application tables. The Storage namespace exists in the local database, but `storage.buckets` is absent because the Storage capability was excluded; the alias `storage_schema_intentionally_excluded` in the test query was therefore misleading. This does not establish a restored Storage service or bucket inventory.

### Determination and limits
This establishes a successful, sanitized **application-database restore rehearsal** for the listed schema and data, with RLS, policies, foreign keys and principal row counts reconciled against the dump inventory. It does not establish a complete Auth restore, Storage service recovery, recovery of project secrets/provider settings/Edge Function runtime configuration/DNS/hosting, tombstone replay, per-category deletion completion, provider deletion, or RPO/RTO. No production credentials, identities, live sessions or refresh tokens were imported. No production or staging changes, deployment, merge, account closure or external deletion request occurred.

### 13.1 Sanitized Auth identity-link rehearsal — 19 December 2026

Following the application-data restore, a separate Auth relationship-data rehearsal was performed against the same isolated local Supabase stack (PostgreSQL 17.12; local GoTrue image `v2.199.0-r0`). The source Auth inventory contained four `auth.users` rows, four `auth.identities` rows, 14 `auth.mfa_amr_claims` rows, 14 `auth.sessions` rows and 127 `auth.refresh_tokens` rows. All other inspected Auth COPY tables were empty.

The four synthetic local user placeholders were retained. A sanitized identity-only SQL file was generated from the four source identity records:
- Source user UUIDs were matched locally to the four placeholder users; no UUID values were emitted into this evidence.
- All four source identities were represented as local synthetic `email` provider links, each with a synthetic provider ID and a minimal identity JSON object. Original provider IDs, email addresses, original identity JSON/claims, passwords, confirmation/recovery tokens, MFA claims, session rows and refresh-token rows were not imported.
- The generated `auth.identities.email` column was omitted from INSERT because the destination schema marks it as generated from `identity_data`.
- The import completed successfully in one transaction.

Read-only post-import assertions returned:
- 4 local placeholder users; 4 identity rows; 4 distinct linked users.
- All four identity rows use the synthetic `local-restore-placeholder:` provider-ID prefix; generated email is NULL; sign-in timestamps are NULL; identity JSON includes the local-placeholder marker and no email claim.
- All four user rows remain locked: email NULL, encrypted password NULL, deleted timestamp set, infinite ban, and anonymous flag true.
- 0 sessions; 0 refresh tokens; 0 MFA AMR claims.

This demonstrates a **sanitized Auth user-to-identity relationship reconstruction**, not a full recoverable Auth backup or working sign-in restoration. Original production identity identifiers and identity claims are deliberately absent; password hashes, MFA state, sign-in/session history, refresh tokens, confirmation/recovery material, and provider/runtime settings remain unrecovered. No real production credential or usable local account was created. Production and hosted staging were not changed.

The local Auth HTTP health endpoint was also checked at its localhost-only published port and returned HTTP 200. Read-only joins confirmed all four restored `public.profiles` rows and all four `public.user_workspaces` rows reference one of the four locked local Auth placeholders (4/4 in each table). A final Auth count remained 4 users, 4 sanitized identities, 0 sessions and 0 refresh tokens. No sign-in was attempted.

### 13.2 Auth deletion dependency analysis — 19 December 2026

A read-only inspection of the isolated local Auth database and the exact GoTrue image release (v2.199.0-r0) was performed to establish the deletion dependency chain. The trigger inspection returned **zero non-internal triggers** on auth.users, auth.refresh_tokens and auth.flow_state. The user_id inventory confirmed that auth.refresh_tokens.user_id and auth.flow_state.user_id have no direct foreign key to auth.users; auth.sessions.user_id does have a foreign key to auth.users.

The source backup was separately scanned without printing any user IDs, token values, emails or provider credentials. Its relevant Auth data counts were:
- auth.sessions: **14** rows.
- auth.refresh_tokens: **127** rows.
- auth.flow_state: **0** rows.
- All 127 refresh-token rows had a non-NULL session_id matching one of the 14 session IDs in the dump; there were **0** missing session references and **0** NULL session references.
- The dump contained no flow-state rows and no provider access/refresh token values in that table.

The exact GoTrue v2.199.0 source was inspected. Its Admin user-delete handler defaults to hard deletion and destroys the user row. The release's Auth schema defines auth.sessions.user_id -> auth.users(id) ON DELETE CASCADE and auth.refresh_tokens.session_id -> auth.sessions(id) ON DELETE CASCADE. Together, these constraints establish the intended hard-delete cascade for the 14 session rows and 127 session-linked refresh-token rows in this backup. This is source/schema analysis, not yet an observed local Admin API deletion rehearsal.

auth.flow_state.user_id has no user foreign key, and the GoTrue Admin delete handler does not explicitly purge flow-state rows. A trusted restore/closure executor must explicitly remove any flow_state rows for the target user before/with Auth deletion and verify zero remain. This particular source dump has zero such rows, but the general executor cannot omit that check. At the time of this analysis, the replay RPC accepted a caller-supplied p_disposition_applied value without performing deletion. That unsafe RPC was subsequently removed in the draft-branch hardening described in §13.3; it must not be reintroduced as a substitute for a trusted replay executor.

No Auth user, token, flow-state record or application row was deleted during this analysis. The four local synthetic placeholders remain locked and intact. No production or hosted-staging changes, account closure, external deletion request, deployment, merge or release occurred. PR #144 remains open, draft and unmerged.

### 13.3 Fail-closed replay hardening — 19 December 2026

The guarded source branch then removed the caller-asserted public replay RPC and removed the service-role INSERT grant on private.account_restore_tombstone_replays. The service role retains SELECT only. The synthetic SQL test now asserts that the former RPC is absent, service_role cannot insert replay receipts, and restore release rejects a request even when all six caller-supplied validation flags are true if the expected replay records are missing.

This is intentionally fail-closed, not a completed replay implementation. No trusted tombstone executor, encrypted sidecar download/decryption adapter, restored-subject resolver, Auth Admin deletion integration or post-delete verification transaction is present yet. This source-only change has not been deployed to hosted staging or production. The earlier staging execution in §13.2/previous historical evidence applies to the earlier migration revision, not this latest hardening.

### 13.4 Automated GoTrue hard-delete integration test added — 19 December 2026

A new disposable-local-Supabase integration test, scripts/test-auth-hard-delete-cascade.mjs, has been added to the CI workflow. It creates one synthetic local Auth user, signs in to create a real Auth session and refresh token, confirms that the token is linked to the session, then uses the local GoTrue Admin API hard-delete endpoint. The test expects the user, sessions and session-linked refresh tokens to be deleted by the database cascade. It also inserts a synthetic flow_state row, verifies it remains after Auth deletion, and explicitly removes it to model the required trusted closure cleanup step.

The test does not print user IDs, emails, passwords, access tokens or refresh tokens. It operates only against CI's disposable local Supabase stack. At this evidence-register update, the workflow run for the latest branch head has not yet reported a completed conclusion; this is recorded as a test added, not a test passed. No production or hosted-staging account, schema, provider or backup was changed.

### 13.6 Auth deletion chain confirmed and v2 sidecar manifest introduced — 19 December 2026

The exact-head local CI run #1880 for source head e32d70c067e398c4d1ce420c5e9970aaaa5355b0 completed successfully with no failed steps: https://github.com/HamUniversal/Einsteinminds/actions/runs/50483285750. The GoTrue v2.199.0 hard-delete test passed on a disposable local stack, confirming that an Admin API hard delete removes a synthetic user's session and session-linked refresh token, while an independently inserted synthetic flow_state row remains until explicitly purged. The test then verified zero remaining user, session, refresh-token and flow-state rows. The R42 closure persistence test and real local Auth/JWT/Edge Function/RLS test also passed.

The next draft revision adds a v2 tombstone envelope containing the full 22-category terminal disposition list and the retention basis/expiry for retained categories. Its synthetic integrity/coverage test is added to the CI workflow but has not yet run on this new head. The migration also contains an explicit DROP FUNCTION IF EXISTS for the former v1 boolean-only replay RPC to remove it if the hardening is later applied as an upgrade. These are source changes only: no hosted staging/production migration, deletion, external sidecar upload or replay occurred.

### 13.7 Trusted tombstone replay orchestration contract added — 19 December 2026

CI run #1881 for source head 8ca77a8e0cb2ee9a61e91866c0754e838a781555 completed successfully: https://github.com/HamUniversal/Einsteinminds/actions/runs/50483812644. The run passed v2 envelope type-check and synthetic integrity/coverage tests, durable closure/quarantine SQL tests, GoTrue Admin hard-delete session/refresh-token cascade and explicit flow_state purge integration, and local Auth/JWT/Edge Function/RLS integration. No hosted account or production data was touched.

The next guarded source revision adds an adapter-driven replay orchestrator contract and synthetic tests. It requires verified quarantine/sidecar metadata, complete v2 envelope and target-snapshot scope, durable replay target preparation, all category dispositions, managed Auth security-artifact disposition, explicit flow_state purge before GoTrue hard-delete, complete post-condition verification, and receipt write/read-back only after verification. A duplicate successful replay is a no-op only after current postconditions and quarantine are checked. The helper uses mock adapters and performs no live network, database, Auth, KMS or object-store operations. This source/test addition remains pending exact-head CI validation.
### 13.8 Replay sidecar byte-integrity hardening — 19 December 2026

The exact-head CI run #1882 for source head 4a9b96cf437b2de3dd1b1ab58f64203bd901b37a completed successfully with 89 steps and no failures: https://github.com/HamUniversal/Einsteinminds/actions/runs/50484275070. It passed the replay orchestrator type-check and synthetic ordering/idempotency tests, durable restore-quarantine SQL checks, GoTrue session/refresh-token deletion and flow_state purge test, real local Auth/JWT/Edge Function/RLS integration, and isolated stack/container cleanup.

A follow-on source hardening recomputes ciphertext SHA-256 before decryption, validates a 12-byte AES-GCM IV and opaque key-reference format, and binds replay-receipt read-back to the exact envelope integrity hash. This follow-on source change is not covered by run #1882 and awaits a new exact-head CI result. No external encrypted object was read or decrypted; the run uses mocked sidecar adapters.

### 13.9 Boolean release interface removed; evidence-bound release records added — 19 December 2026

The source-only replay migration now drops the legacy release RPC that accepted six caller-supplied true/false flags. The replacement requires six append-only, evidence-hash-bound records for Auth, RLS, foreign keys, billing linkage, learner export disabled and provider egress. The release RPC reads those records, replay receipt reconciliation and pending-target state directly before unquarantining. The new ACL tests check that the release evidence table is not directly writable by service_role and that the release-record and release functions are SECURITY DEFINER, search_path-pinned and service-role-only.\n\nCI #1886 applied the durable replay migration and passed the SQL persistence/ACL step; its GoTrue integration exposed a malformed UUID test regex. Later iterations fixed the UUID fixture, quieted psql command output, and changed the prepare-RPC argument to the envelope's 22-category array. CI #1889 then identified an unavailable jsonb_object_length call. Subsequent SQL hardening iterations revealed malformed/truncated receipt-check text and finally a duplicated migration tail after the first COMMIT. Those failures belong to their respective earlier source heads and are not passes for the current migration.

### 13.10 Current replay-migration repair and honest release boundary — 19 December 2026

The replay migration is now replaced atomically with the first complete 688-line transaction from the draft source, removing duplicated SQL and all trailing fragments after the transaction's first COMMIT. The applied-receipt guard is a simple non-null binding check; the replay-target table separately validates opaque target-reference and SHA-256 formats. The category-manifest object-key count uses jsonb_object_keys(). A fresh exact-head CI run is required before this migration can be called validated.

The legacy six-boolean release function is removed from the base persistence migration; the v2 release function requires six append-only evidence-digest attestations and reconciles verified replay receipts and pending targets. These attestations are created by a trusted server worker, not independently verified documents; current tests use synthetic hashes. No provider contract, ZDR, telemetry, PayPal, provider-deletion or backup-expiry status is inferred from these rows.

The tombstone sidecar remains a backup-protection artefact and is constrained to completed_with_retention with no all-data-erased claim. A final erasure statement must be a separate post-retention completion receipt. Learner export remains disabled. No live user deletion, account cancellation, hosted migration, deployment, merge or release was performed.

### 13.11 Exact-head durable replay and synthetic GoTrue integration passed — 19 December 2026

CI run #1897 for source head `4db367b1e6f23991e5a9067df6c72c30c79f7d61` completed successfully: 89/89 steps, no failures. Run: https://github.com/HamUniversal/Einsteinminds/actions/runs/50491537146.

The isolated Supabase migration applied successfully. Durable replay persistence/ACL checks passed. The synthetic GoTrue integration created a local account and session/refresh token, prepared the 22-category replay target, detached the subject binding, purged `auth.flow_state` before Auth deletion, hard-deleted through GoTrue, purged a simulated late-arriving flow-state row, verified Auth user/identity/session/refresh-token/flow-state residuals, marked all 22 category dispositions verified, wrote the manifest/envelope-hash-bound replay receipt, recorded the six release-check attestations, and released only the synthetic quarantine. Local Auth/JWT/Edge Function/RLS integration and isolated Supabase/container cleanup passed.

This validates the source SQL state machine and local GoTrue deletion path on synthetic CI data only. It does not connect the orchestrator to a deployed production worker, perform real category-specific data deletion, use a real KMS/object-store sidecar, prove provider contractual protections or ZDR, obtain PayPal/provider deletion receipts, or prove physical backup expiry. The six CI release hashes are synthetic. Learner export remains explicitly disabled/unavailable, and no hosted staging or production migration/deployment/user deletion was performed.

## 14. Read-only provider, staging, backup and CI verification — 20 December 2026

This update records live read-only checks. No application data rows were read, and no production or provider setting, schema, deployment, billing state, or account was changed.

### Exact-head validation
- Current source branch head before this evidence-only update: `6e6a8a045945a6bb4419bd09f86f10607c781ea9`.
- PR #144 remains open, draft, unmerged, and stacked on PR #116.
- Exact-head GitHub Actions run [#1898](https://github.com/HamUniversal/Einsteinminds/actions/runs/50491933401) completed successfully. The validation job's 84 substantive steps and post-job cleanup all completed successfully. This is source and disposable-local-stack validation; it is not hosted deployment or production proof.
- Run [#1897](https://github.com/HamUniversal/Einsteinminds/actions/runs/50491537146) passed the v2 durable replay/GoTrue synthetic integration on commit `4db367b1e6f23991e5a9067df6c72c30c79f7d61`. The test is isolated CI only.

### Supabase live deployment boundary
Read-only checks on 20 December 2026:
- Production project `fxxjainrhtdezyzbqynn` migration history ends at `20261121213015 require_undo_ownership_ledger`. It has no R42 account-closure persistence or v2 replay migration.
- Production's active Edge Function inventory contains no account-closure worker, tombstone replay worker, or restore hook.
- R42 staging project `ndbqwonnbxhrcgzhnulb` has migration `20261218193846 r42_account_closure_persistence_v1`, but no v2 replay migration.
- R42 staging's private schema contains the v1 closure/restore tables, with RLS enabled. Its available v1 closure/restore RPCs are service_role-only with an empty search_path. The v2 replay tables and v2 RPCs from the draft source branch are not present in hosted staging.
- Staging has an active `account-export-preview` Edge Function, but the learner-facing export remains incomplete/non-deployable and must remain unavailable. The inventory does not show a production closure/replay worker.
- The isolated v2 SQL and GoTrue evidence in CI must not be represented as a deployed or production-tested account-deletion workflow.

### Hostinger backup availability
- The active Hostinger Node.js website for `einsteinminds.com` maps to hosting account `u715692369`.
- Read-only backup snapshot inventory includes scheduled file and database snapshots created **20 December 2026 08:34:05 UTC**: website archive 279,899,085 bytes; database archives 23,699 bytes and 1,420 bytes.
- A manual snapshot from **18 December 2026 07:36:46 UTC** is also listed: website archive 265,679,587 bytes plus the same two database archives. Earlier manual snapshots are also retained in the Hostinger 49-day listing.
- Hostinger's recent restore-history list and backup-request list both returned empty. Snapshot presence is verified; no restore rehearsal or successful restore receipt is evidenced by these endpoints.

### Dropbox encrypted backup objects and scope
- Dropbox confirms both encrypted DMGs exist in `/Einsteiminds Ian/Einsteiminds files`, each downloadable and 4,231,168 bytes:
  - `EinsteinMinds-Production-20261218T172344Z-Encrypted.dmg` — server modified 19 December 2026 06:44:23 UTC; Dropbox content hash `04bcb23f40e4b003ea9d6690497dbd24aa30a0af0c5ccb7c5a4d9e320f5911a5`.
  - `EinsteinMinds-Production-20261218T172344Z-Encrypted-RECOVERY.dmg` — server modified 19 December 2026 08:52:22 UTC; Dropbox content hash `ae86948dc7e571fa64ff88ba82c5d57431f10385f7138c7a453abee561ac3685`.
- The two Dropbox content hashes differ. This establishes that the two stored encrypted images are not the same object content; it does not, by itself, establish corruption. The recovery-image hash is the same value as the owner's previously recorded local Dropbox-content-hash calculation in §12. Dropbox's content hash is not a SHA-256 checksum.
- The Dropbox backup folder contains the two DMGs and the two backup-generation shell scripts; no separate manifest/checksum file was found in that folder. The owner's previously supplied local evidence for the recovery DMG (AES-256 image verification, read-only mount, source-folder comparison and source SHA256SUMS check) remains owner-reported rather than re-executed in this hosted audit.
- Inspection of the backup-generation script confirms it creates a Supabase logical dump of custom roles, application schema and application data, with local SHA-256 checks. Its own scope notes exclude Supabase-managed Auth/Storage schemas, Storage object bytes, Edge Function source/configuration, project secrets, Auth provider settings, DNS and Hostinger website files. Prior local restore evidence further established that the data dump contains some Auth-managed rows (including users, identities, sessions and refresh tokens) despite the inaccurate `BACKUP_SCOPE.txt` statement, but does not include a complete managed Auth schema or runtime configuration. Treat the DMG as sensitive and as a **partial backup**, not a full-platform recovery image.
- No binary download, decryption, independent DMG SHA-256 recomputation, Hostinger restore, or full platform restore was performed in this audit.

### Provider controls and deletion evidence
- Existing signed-in Groq console evidence recorded in §10–11 reports Global ZDR and inference ZDR enabled, Batch/file persistence off, and fine-tuning/LoRA off for the owner-confirmed production-linked organization. This is configuration evidence at the time inspected, not a historical audit trail or proof that the customer-specific contract is effective. The legal customer identity, contracting party, acceptance/effective date and any offline agreement remain unverified.
- Existing Cloudflare account evidence recorded in §9–11 reports no configured AI Gateway endpoints, Logpush jobs or OpenTelemetry destinations, and disabled Workers Logs/Traces on the two inspected static Workers. Cloudflare DPA applicability/acceptance for the responsible legal entity and the production route-enable flag remain unverified.
- Public provider terms do not constitute customer-specific acceptance records. No provider deletion completion receipt, PayPal cancellation confirmation, or physical backup-expiry/final-deletion receipt was found in the evidence inspected.
- The synthetic six-check release attestations used in CI are test fixtures/hashes. They do not verify the actual provider contracts, telemetry routes, billing state, external storage or deletion receipts.

### Determination
**NOT COMPLETE.** The current source passes exact-head CI, the v2 replay state machine passes isolated synthetic Auth/SQL integration, staging v1 persistence and its service-role-only controls are present, and remote backup objects plus recent Hostinger snapshots are present. The v2 replay migration is not deployed to staging or production; production has no closure worker; no KMS-backed immutable sidecar or trusted replay adapter is deployed; no full-platform backup/restore has passed; external provider legal applicability, PayPal/provider deletion and physical backup expiry are not evidenced. Learner account export remains disabled and unavailable. No production migration/deployment, account deletion, billing cancellation, provider deletion request, DPA acceptance, or PR merge was performed.


## 15. AWS encrypted recovery object and hosted R42 replay v2 — 20 December 2026

### AWS recovery sidecar
- Account 809379394707, region us-west-2 (Oregon). The dedicated bucket is einsteinminds-recovery-809379394707-us-west-2; default SSE-KMS uses customer-managed key arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c, alias alias/einsteinminds-recovery.
- The key is Enabled with automatic annual rotation (365 days). The bucket has Object Lock enabled, versioning enabled, default COMPLIANCE retention of 365 days, all four Block Public Access controls enabled, and the exact customer-managed SSE-KMS key as its default encryption.
- The 365-day Compliance retention on this one platform recovery image is a narrow, explicit owner-approved exception recorded on 20 December 2026. The approved lifecycle register otherwise limits customer-controlled encrypted backup copies to 30 days. AWS documents that explicit per-object Object Lock retention supplied on PUT overrides the bucket default. Therefore any future per-account backup object may use this bucket only when the worker explicitly sets and verifies its approved per-object retention of 30 days or less; omitting the per-object setting would inherit 365 days and violate the default lifecycle policy. Tombstone sidecars need their own event-based, per-object retention/expiry calculation and must not inherit the bucket default accidentally.
- Exactly one object was uploaded. Its actual key is EinsteinMinds-Production-20261218T172344Z-Encrypted-RECOVERY.dmg at the bucket root (not under the initially intended backups/2026-12-18/ prefix). Its displayed S3 size was 4.0 MB; S3 object details showed SSE-KMS using the expected key, Bucket Key enabled, and COMPLIANCE retention until 20 December 2027 08:53:25 UTC−05:00. No user-defined SHA-256 metadata was written. The object was not copied or renamed because a duplicate would receive a separate irreversible retention period.
- Owner downloaded the object from AWS to the Mac and independently reported exact local size 4,231,168 bytes and SHA-256 d19832426881e3850f6a24668c36ce094c202d60b89cd19a77453cb930d2233a, matching the previously verified recovery-image checksum. This closes byte-for-byte integrity of the AWS copy. The root-level key is the canonical object location for this copy.
- No AWS access key, IAM worker principal, S3/KMS automation adapter, or tombstone sidecar worker has yet been provisioned. The bucket is currently a verified storage target, not yet an automated application-integrated recovery service.

### R42 staging restore-replay v2
- Applied account_restore_replay_v2 to R42 staging only as migration version 20261220140658, after confirming v1 closure/replay ledgers had zero rows.
- Hosted staging previously retained a legacy caller-asserted record_account_restore_tombstone_replay_v1(..., disposition_applied, ...) RPC and direct service_role INSERT permission on the replay receipt table. Two narrow corrective migrations were added to this PR branch and applied to R42 staging only: 20261220140829 account_restore_replay_v2_legacy_rpc_cleanup drops the old RPC; 20261220140857 account_restore_replay_v2_receipt_acl_cleanup revokes direct INSERT from service_role.
- Current v2 replay tables all have RLS enabled. All seven v2 replay/release RPCs are SECURITY DEFINER with empty search_path; execution is granted only to service_role. Browser roles cannot execute them. service_role has SELECT but not INSERT/UPDATE/DELETE/TRUNCATE on the v2 replay ledgers, and no direct INSERT on account_restore_tombstone_replays.
- The repository's scripts/test-account-closure-persistence.sql was executed against hosted R42 staging as a rollback-only transaction after the corrections. It passed the v1 persistence/outbox/quarantine assertions, v2 RPC ACL assertions, replay-receipt immutability assertions, and the fail-closed restore-release assertion. A subsequent read-only count confirmed zero synthetic Auth user, closure operations/events/dispositions/outbox, tombstone sidecars/receipts, restore quarantines, replay targets/dispositions, and release checks persisted.
- This hosted test does not exercise the end-to-end GoTrue Admin API hard-delete against the hosted staging Auth service. The repository's separate scripts/test-auth-hard-delete-cascade.mjs covers real GoTrue Admin deletion, synthetic sessions/refresh tokens, late-arriving auth.flow_state, 22 category dispositions, hash-bound receipts and six release checks in the disposable local Supabase integration workflow. It is CI/local integration evidence, not a live production deletion.


- A reproducible copy of the hosted SQL rehearsal is now tracked as scripts/test-account-restore-replay-v2-hosted.sql. It uses a clearly synthetic Auth UUID/email, exercises the hosted SQL flow and terminates with ROLLBACK. The same script passed on R42 staging on 20 December 2026. It does not call the hosted GoTrue Admin HTTP API; the live service-level Admin deletion remains unverified on hosted staging.
- The hosted v2 replay rehearsal and ACL tests validate staging database behavior only. They do not imply a deployed background worker, connected AWS sidecar adapter, or production account deletion service.

### Hostinger recovery inventory
- The 20 December scheduled Hostinger account backup is present: website archive 279,899,085 bytes, database snapshots 23,699 bytes and 1,420 bytes. The 18 December manual archive is also present: website archive 265,679,587 bytes and the same two database archive sizes.
- Hostinger's latest-restore list and recent backup-request list both returned empty. No Hostinger restore was initiated or tested. These account snapshots remain separate from the Supabase database/Auth/Storage and AWS recovery image.

### Current release boundary
- R42 staging now includes the v2 replay schema and hardened RPC ACLs; the outbox worker, first-party deletion adapters, AWS KMS/S3 sidecar adapter, backup-expiry feed and restore-time application hook are still not implemented/deployed.
- Production Supabase and the live Einstein Minds website were not changed. No real account was closed, no Auth user was deleted, no provider deletion was requested, and no quarantine was released for a real restore.
- Learner export remains explicitly incomplete and unavailable to learners. PR #144 remains draft-only and stacked on PR #116, which remains stacked on PR #115. Do not merge or deploy these branches to production until worker integration, full-platform restore, provider/legal evidence, exact-head CI and release checks are complete.
