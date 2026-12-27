# GEA provider disposition and recovery closure runbook
**As of:** 2026-12-26  
**Scope:** Owner-side evidence required to close the remaining GEA account-deletion and recovery gates. This document is not a deletion request, account-closure approval, or production change.

## Current disposition

## Latest Hostinger snapshot — 2026-12-26

A fresh read-only backup inventory confirms a new scheduled whole-account snapshot completed at **2026-12-26T08:34:04Z**:

- Archive: `e081fc6e1dc6c4a45cb6d5284cecafdf`.
- Website files: snapshot `05bb202d`, **314,016,518 bytes**.
- Hosting database `u715692369_db_Lez7SWWI`: snapshot `d9a4404a`, **23,699 bytes**.
- Hosting database `u715692369_TheSuperTalent`: snapshot `f9dbf330`, **1,420 bytes**.
- No pending backup requests or restore operations were listed.

This supersedes the Dec 24 Hostinger snapshot as the newest observed account recovery point. It remains a Hostinger-only backup: it does not include the separate Supabase project, provider state, or a verified restore. The disposition remains **`not_rehearsed`**; no restore was started.


## Production RLS/grant readback — 2026-12-26

A fresh read-only PostgreSQL catalog/privilege check covered all 14 tables returned by the Supabase `rls_enabled_no_policy` advisor finding:

- All 14 tables have RLS enabled.
- `anon` and `authenticated` have **no SELECT, INSERT, UPDATE, DELETE or TRUNCATE table privileges** on any of the 14 tables.
- The eight `private`-schema tables also deny `USAGE` on the `private` schema to both roles.
- The six `public`-schema tables have ordinary public-schema usage, but still grant neither role any of the five tested table privileges.
- `service_role` has SELECT on all 14 tables, consistent with the observed backend-only access pattern.

Machine-readable readback: `supabase/releases/production-rls-grant-readback-2026-12-26.json`.

## Supabase Auth plan constraint — 2026-12-26

The production organization `gttaawulmqxbtgcronjx` currently reports the **Free** plan. The live Auth advisor returns one warning: leaked-password protection is disabled. Supabase documents this feature as available on **Pro and above**; the current public Pro starting price is **$25/month**, with extra project charges possible under its pricing schedule.

No plan upgrade has been authorized or applied. Keep the warning visible rather than pretending an application-side password rule is equivalent to Supabase's HaveIBeenPwned-backed leaked-password check. Free-plan mitigations can include strong minimum-length/character requirements and MFA where supported, but do not close this specific advisor finding.

References:
- https://supabase.com/docs/guides/auth/password-security
- https://supabase.com/pricing

**Disposition:** no direct anon/authenticated table access was observed in these grants. Keep the advisor findings documented for human review; this check does not assess every RPC/Edge Function path and does not replace a broader independent security review. No grants, policies, RLS settings or production data were changed.

## Dedicated Acceptance project readback — 2026-12-26

The connected Supabase account has a separate, healthy Acceptance project vtxgzbpywzfsxuqrbcfn (Einsteinminds-R42-Acceptance, region us-west-1). It contains **56 applied migrations**, including the GEA candidate, tenant/evidence/consent/export, account-closure and restore/replay schemas. This is not the production project.

A fresh table inventory readback reports RLS enabled on all listed tables and:
- **Zero rows** in learning_evidence_events, learning_record_consent_events, learning_assessment_sessions, profiles, user_workspaces, tenant_registry, tenant_role_grants, learner_relationships, account_closure_operations, account_closure_outbox, account_closure_completion_receipts, account_restore_quarantines, and account_restore_release_checks.
- private.tenant_authority_events: **3,102 rows**. These are retained audit events; this readback does not classify their origin or remove them.
- private.account_closure_category_catalog: **22 rows**, the expected lifecycle category catalogue.

This confirms the key learner, consent, tenant-registry and account-closure operational tables are empty after hosted acceptance cleanup. It does not prove the retained authority-audit rows are synthetic, does not replace an audit-log review, and is not a production learner journey test. The hosted test runs separately report GEA Acceptance 10/10 and Tutor/MCP 11/11 passed on PR head 635d20d522450b840e795bced916ad9088c55b9e.

The candidate implementation intentionally fails closed. The lifecycle inventory requires provider-specific, environment-bound receipts; an operator cannot close a gate by changing a status field. The staging account-closure worker still restricts PayPal cancellation and Auth deletion to synthetic staging identities. Groq, Cloudflare Workers AI, OpenAI Realtime, runtime-log disposition, backup inventory and tombstone publication have no production adapters or verified receipts.

No live provider account was changed by this work.

## 1. Evidence contract

For every provider target, preserve a provider-generated receipt or support-case record and a separately verifiable readback. The existing lifecycle evaluator requires:

- Exact provider binding: `providerKey`, `providerName`, endpoint host, an owner-confirmed opaque `providerAccountRef` for the exact Einstein Minds organisation/project, and the exact data category. A receipt from another project under the same provider is not acceptable.
- Provider-issued request, support-case or independently verifiable readback ID (`providerRequestId`).
- Exact disposition: `deleted`, `retained`, `not_applicable`, or `non_retention_verified`.
- Independent verification: evidence reference, SHA-256 of the receipt/evidence artifact, UTC verification timestamp, and production environment binding.
- For retained records, an explicit provider-confirmed expiry timestamp and a non-empty legal/contractual retention basis code.
- Every receipt is scope-bound: deletion category, adapter destination, finalizer action, export source ID and recovery component must match the exact inventory row. Evidence cannot be reused to certify a different row.
- Evidence must not contain API keys, access tokens, learner prompts, full user identifiers or other unnecessary personal data. Hash stable identifiers where linkage is required.

A policy page or a console toggle alone does not prove a particular customer’s configuration or disposition. Save the actual account/project setting readback alongside the request/receipt. A provider statement that data is “not retained by default” is not account-specific evidence until the configured project, feature, logging and route are checked.

The candidate currently recognises these distinct outcomes:
- `deleted`: provider confirms the specified data was deleted and independent verification supports that result.
- `retained`: provider identifies the data category, contractual/legal basis, isolation status if applicable, and exact expiry.
- `non_retention_verified`: the exact endpoint/features used, account-level retention settings and applicable contract establish that the customer-content category was not persisted; usage/operational metadata must be declared separately.
- `not_applicable`: evidence demonstrates the relevant provider/service was never used for that account/category.

Do not describe `retained` as deleted, or confuse subscription cancellation with data deletion.

## 2. Provider-by-provider owner steps

### GroqCloud — Tutor inference

**Published controls to account for**
- Groq says standard inference inputs/outputs are not retained by default; it may temporarily log customer content for reliability or abuse investigations for up to 30 days. Groq documentation says organisation admins can enable Zero Data Retention (ZDR) globally or per feature in Data Controls; this disables those content logs but does not erase historical data or separately retained usage metadata.
- Batch input/output files can remain for 30 days unless deleted earlier; fine-tuning weights and datasets remain until the customer deletes them.
- Groq’s DPA says a customer may request deletion of Personal Data in Groq’s possession/control on termination, with a maximum period of 180 days, subject to legal retention and securely isolated backup copies.
- Groq’s Trust Center directs organisation admins to the Privacy Portal for account deletion.

**Owner actions**
1. In the Groq organisation used by Einstein Minds, export/read back the organisation/project identity and Data Controls settings. Confirm whether ZDR is enabled and whether it applies to every Einstein Minds project.
2. Inventory whether Batch, Files, Fine-tuning or LoRA features were used. Delete any customer-created batch/file/fine-tune assets no longer needed through the account controls/API; capture provider IDs and final state.
3. Check the actual Tutor endpoint route and any reliability/abuse retention setting. Record whether customer prompt/output content could have been logged and whether usage metadata remains.
4. Submit a scoped deletion request through Groq’s Privacy Portal for any residual personal/customer data that must be deleted. Do not close a shared Groq organisation if it also serves other applications.
5. Preserve the case ID, provider response, data categories covered, deleted/retained result, and any backup isolation/expiry date.

**Evidence required:** signed-in organisation/project readback; Data Controls setting evidence; feature inventory; Privacy Portal case/receipt if deletion is requested; provider response with any retention expiry. A ZDR toggle does not by itself prove historical data deletion.

Official references:
- https://console.groq.com/docs/your-data
- https://console.groq.com/docs/legal/customer-data-processing-addendum
- https://trust.groq.com/faq

### Cloudflare Workers AI — Tutor inference / voice synthesis

**Published controls to account for**
- Cloudflare Workers AI data-usage documentation, updated 2026-10-16, says standard inference requests do not retain inputs/outputs after processing and customer content is not used to train models.
- That zero-retention commitment does not cover content that Einstein Minds directs into R2, KV, Durable Objects, Vectorize, AI Gateway logging/caching, application logs, asynchronous/batch features, uploaded files/adapters or other stateful features.
- Cloudflare may retain operational metadata (for example account/model identifiers, timestamps, sizes, latency and status/error codes) separately from customer content; legal/contractual exceptions also apply.

**Owner actions**
1. Identify the exact Cloudflare account, account ID, AI binding, worker names and environment used by Einstein Minds. Do not assume all Workers AI services belong to the same account/project.
2. Read back Workers AI usage and the applicable feature/retention settings. Check whether the application also uses AI Gateway, caching, Logpush, R2, KV, Durable Objects, Vectorize, batch features or uploaded adapters. Record content retention separately from operational metadata and from any content sent onward to another provider.
3. Inspect deployed worker code and logging configuration for request bodies, prompts, generated content, voice data or user identifiers written to logs. Review invocation/custom logs and any Logpush destinations.
4. Remove only confirmed account-bound content objects and logs under an approved retention policy. Keep shared operational metadata only where the declared policy requires it.
5. Obtain provider/support confirmation where data has been routed to stored features or log destinations that cannot be independently verified from account controls.

**Evidence required:** Cloudflare account/worker identity; Workers AI and AI Gateway configuration readback; storage/log destination inventory; per-category deletion readback or provider case; retention expiry where applicable. A standard inference ZDR statement does not cover content intentionally written to Workers logs/storage or sent to another AI provider.

Official references:
- https://developers.cloudflare.com/workers-ai/platform/data-usage/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/

### OpenAI API / Realtime voice

**Published controls to account for**
- OpenAI’s API documentation says abuse-monitoring logs may contain prompts/responses and are retained for up to 30 days by default, with legal/safety exceptions.
- Zero Data Retention (ZDR) and Modified Abuse Monitoring (MAM) require prior approval. Organisation and project settings can differ; the project setting can override the organisation default.
- The published endpoint table lists `/v1/realtime` as having up to 30 days of abuse-monitoring retention, no application-state retention, and ZDR eligibility (subject to limitations). Other endpoints/features may persist application state until deleted; inspect the endpoints actually used.

**Owner actions**
1. Identify the exact OpenAI organisation/project associated with the Realtime API credential. Confirm whether voice requests use `/v1/realtime`, `/v1/live/sessions`, or any other endpoints.
2. Read back the project-level Data Controls setting (not just the organisation default). Check whether ZDR/MAM has actually been approved and enabled for that project.
3. Inventory any stored files, assistants, threads, vector stores, conversations, evals, batches or other stateful resources associated with Einstein Minds. Delete only the resources confirmed as Einstein Minds-owned and no longer required.
4. Check whether API request/response logging was enabled and which endpoints were invoked. If the default 30-day abuse-monitoring category applied, record its retention end date unless OpenAI confirms deletion earlier.
5. Where a provider-side deletion request is required, use the organisation owner’s approved OpenAI support/contact channel and preserve the request ID and written response.

**Evidence required:** organisation/project binding; project-level retention readback; endpoint/feature inventory; deletion receipts for stored resources; provider support receipt or a documented expiry for retained abuse-monitoring records. Do not infer ZDR from the API key existing or from ChatGPT account settings.

Official references:
- https://developers.openai.com/api/docs/guides/your-data
- https://help.openai.com/en/articles/9047878-how-can-i-contact-sales

### PayPal — subscriptions and payment metadata

**Important distinction**
- Cancelling a subscription prevents future billing under that subscription; it does not erase the merchant’s PayPal transaction ledger or prove that PayPal deleted its legal/accounting records.
- PayPal’s Developer Agreement requires specified PayPal User Information stored by the developer (including information about a user’s balance, payment method used to fund a transaction, transaction history, last four payment digits and date of birth) to be deleted within 48 hours of receipt; other PayPal User Information must be deleted at the earliest commercially reasonable time. This describes the developer’s stored copies and does not promise deletion of PayPal’s legally retained transaction records.
- PayPal sandbox account deletion leaves sandbox transactions and notifications in the sandbox. Sandbox evidence is not production evidence.

**Owner actions**
1. Confirm the exact live PayPal merchant account and live application used by Einstein Minds. Keep sandbox and live app credentials/data separate.
2. Inventory the Einstein Minds-owned subscription IDs and local subscription metadata. For each active subscription, use the live Subscriptions v1 POST /v1/billing/subscriptions/{id}/cancel operation only after confirming the exact Einstein Minds subscription and authorised closure request. Then read back GET /v1/billing/subscriptions/{id} and verify status=CANCELLED; reconcile the BILLING.SUBSCRIPTION.CANCELLED webhook where configured. Do not treat an HTTP success alone as the completed receipt.
3. Remove/minimise local account-bound PayPal identifiers and personal data according to the Developer Agreement and approved financial-record retention policy. Preserve only minimal legally required merchant-side audit evidence.
4. For PayPal-held data, submit any applicable privacy/data-subject request through the merchant’s approved PayPal channel. Obtain PayPal’s response and any retention exception/expiry; do not represent cancellation as deletion.
5. Record separately: subscription cancellation receipt, local-copy deletion verification, PayPal privacy/support response, and any legally retained transaction data.

**Evidence required:** live merchant/app identity; per-subscription cancellation receipt and readback; local minimisation/deletion audit; PayPal privacy case ID/response or documented legal retention basis. No sandbox request can satisfy the production gate.

Official references:
- https://developer.paypal.com/platforms/subscriptions/integrate/
- https://developer.paypal.com/sandbox-testing/accounts
- https://www.paypal.com/us/legalhub/paypal/xdeveloper-full?locale.x=en_US

## 3. Platform deletion adapters still required

These are platform operations, not AI-provider settings:

| Adapter | Required implementation/evidence |
|---|---|
| Supabase Auth deletion | Production owner-scoped closure workflow, session/token revocation, verified auth identity deletion and independent absence check; do not deploy the synthetic-only staging worker. |
| Runtime-log disposition | Inventory Supabase/Hostinger/Cloudflare/AI Gateway/Logpush/application logs; remove or pseudonymise account content where permitted; capture provider retention expiry where logs cannot be immediately purged. |
| Backup inventory | Enumerate every backup/snapshot and encrypted/offsite copy containing the account; record encryption, location, access scope, retention window and deletion/expiry. Ensure future restores cannot silently reintroduce a closed account. |
| Tombstone publication | Publish an opaque, non-PII deletion tombstone in the approved durable channel; prove idempotency and prevent deleted references being reattached after restore/import. |
| PayPal cancellation | A production merchant-authorised adapter with live account configuration, idempotent cancellation, per-subscription verification and real receipt storage. Existing adapter is sandbox/synthetic-only. |

Before any production deployment, independent security/privacy review must confirm that receipts contain no raw credentials or unnecessary personal data, that session revocation is addressed, and that retained audit records follow a documented legal basis and expiry.

## 4. Recovery closure — verified vs missing

**Currently evidenced**
- Hostinger Dec 26, 2026 whole-account backup archive: `e081fc6e1dc6c4a45cb6d5284cecafdf`, completed. Files snapshot `05bb202d` (314,016,518 bytes); database snapshots `d9a4404a` (23,699 bytes) and `f9dbf330` (1,420 bytes). Restore history is empty; no restore was performed.
- Hostinger readback: SSL active, HTTPS redirect on, CDN/cache on; six DNS snapshots exist, newest recorded snapshot dated 2026-11-28.
- All 12 active production Supabase Edge Function sources (11 distinct bundles) have provider-returned source/version/hash archive in `supabase/releases/production-edge-functions-2026-12-25/source-bundle.json`.
- Production Supabase readback: 29 migrations, 12 functions, zero Storage buckets and zero Storage objects at the latest check.

**Not evidenced**
- Fresh complete Supabase DB/Auth backup package encrypted with a recovery key and independently read back.
- Live Storage API download against production credentials (current production readback is 0 buckets / 0 objects; Acceptance has a real two-object smoke test, which is implementation verification only).
- Supabase Edge Function configuration, project secrets, Auth provider/SMTP settings, Realtime settings, cron/Vault/configuration and secure secret re-provisioning inventory.
- Hostinger restore rehearsal (file and both database snapshots), DNS/SSL restore and site redeploy rehearsal.
- Isolated full-platform restore and post-restore security/functional acceptance.
- Provider-side state, KMS/key governance and log/backup reconciliation.

**Offsite artifact note:** the connected Dropbox folder `/Einsteinminds Ian/Einsteiminds files` currently lists two 4,231,168-byte encrypted images for the 2026-12-18 production backup and the older backup shell script. The 2026-12-20 encrypted backup is mentioned in earlier verification notes, but it was not discoverable in the connected Dropbox search/listing during this pass. Treat it as unverified until the owner locates and checksum-verifies it in its actual storage destination.

## 5. Restore rehearsal sequence (isolated target only)

1. Approve and create a disposable isolated restore target. Do not use production. Do not overwrite the active Acceptance project: it is a live test environment with existing schema/configuration and test accounts.
2. Capture a fresh production DB dump, Auth data and Storage metadata with the project-specific Supabase URL and server-only service credential. Stream and hash each Storage object; fail the backup if any page, object or checksum is missing.
3. Package Edge Function sources plus exact deploy versions/JWT flags. Add a secret *name* inventory and secure re-provisioning instructions; do not place secret values in the backup manifest.
4. Encrypt the package using a documented recovery-key custody process. Verify checksum after encryption and after a separate off-device read-back. Record the key owner and retrieval procedure separately.
5. Restore the database/Auth data into the isolated target using the documented Supabase restore path. Restore Storage bucket configuration and objects; deploy exact Edge Function bundles with verified secrets/settings; restore host files and validate DNS/SSL procedure without changing live DNS.
6. Run schema/RLS/ACL checks, Auth sign-in/logout/session revocation tests, Storage object hash checks, function/JWT smoke tests, curriculum/Tutor smoke and a synthetic account-closure journey. Confirm no production identifiers or live transactions were introduced.
7. Capture the restore target, source backup IDs, start/end times, checksums, restored counts, deviations, failures and independent reviewer sign-off. Destroy the disposable target only after the evidence is safely retained and the owner approves that cleanup.

A successful SQL replay or Storage helper test alone is not a full-platform recovery rehearsal.

## 6. Rollout rule

Keep PR #182 draft/unmerged and keep `EM_R42_LEARNING_RECORDS_ENABLED=false`. Do not apply the GEA migrations or deploy GEA learner-data functions to production until:
- Every required account-deletion category and production adapter has independently verifiable evidence;
- The account export is complete for all declared source scopes (or the product and legal owners explicitly approve a clearly bounded exclusion); 
- The encrypted full-platform backup and isolated restore/redeploy rehearsal pass;
- Hosted positive learner/guardian consent/evidence/disclosure and institutional onboarding gates pass;
- Independent security/privacy/jurisdiction review and signed rollout approval are recorded.

Passing CI and hosted synthetic tests are necessary engineering evidence, not production rollout authorisation.


## 7. Production Supabase advisor readback — 2026-12-25

A fresh read-only query checked all 14 production tables reported by the Supabase `rls_enabled_no_policy` informational advisor. RLS is enabled on each, and both `anon` and `authenticated` have no table-level SELECT, INSERT, UPDATE or DELETE privilege on any of the 14. This is consistent with a backend-only deny-by-default design; it is not a substitute for reviewing privileged service-role/function paths, but no direct client table privilege was found in this check.

The production advisor still reports 14 unindexed foreign keys. The candidate migration `20261225150000_r42_fk_supporting_indexes_v1` adds 24 additive btree indexes (14 production-baseline FKs plus 10 candidate GEA FKs) and passed the exact PostgreSQL 17/production-baseline validation. These indexes are candidate-only; they do not improve production until an approved rollout applies them.

One production security warning remains: Auth leaked-password protection is disabled. It needs an explicit Auth configuration decision and must be verified in the dashboard/API before production approval. No setting was changed in this pass.
