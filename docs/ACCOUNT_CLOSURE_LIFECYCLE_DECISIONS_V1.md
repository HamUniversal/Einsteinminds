# Account Closure Lifecycle Decision Contract v1.1

**Status:** Owner-approved policy baseline; implementation, provider-evidence and recovery gates remain open.
**Date:** 16 December 2026
**Evidence baseline:** `docs/ACCOUNT_CLOSURE_IMPACT_REGISTER_V1.md`
**Machine-readable contract:** `governance/account-closure-lifecycle-decisions-v1.json`
**Schema:** `schemas/account-closure-lifecycle-decisions-v1.schema.json`

## 1. Purpose and limits

This specification records the account owner's explicit 16 December 2026 authorization of nine conservative account-lifecycle policy dispositions. The approval is a product/engineering policy decision; it is not a legal determination, a provider contract acceptance, proof of lawful basis in every jurisdiction, proof that any provider setting is enabled, or proof that any data has been deleted.

The policy values below are now approved. Implementation and external evidence remain separately gated. No account-closure endpoint, Auth deletion handler, billing cancellation, schema migration, provider deletion request, or production feature activation is introduced by this document. Statutory financial/tax retention remains event-based and must be set from applicable legal requirements rather than guessed.

## 2. Owner-approved policy decisions

Owner authorization was recorded on **16 December 2026**. These are approved policy defaults, not claims that the corresponding workflow is implemented or every data source is dispositioned.

| Decision | Approved default | Implementation/evidence state |
|---|---|---|
| Consent and learning audit | Retain minimized consent/audit metadata for **90 days** after the later of the final consent event or verified closure; use a pseudonymous actor reference detached from Auth. No prompts, transcripts or raw tutor conversations in the audit record. | Isolated FK/cascade tests and actor-reference implementation pending. |
| Eligibility reviewer attribution | Retain the decision event for **90 days** from its event timestamp with an opaque reviewer reference; revoke reviewer authority immediately on closure. | NO ACTION FK handling and reviewer closure tests pending. |
| Tenant roles and authority history | Revoke active grants immediately. Retain minimized authority events for **365 days** after the later of the last event or closure, using opaque actor/subject references. | Tenant relationship, role revocation and audit lifecycle tests pending. |
| Account-wide export | A future completed archive expires after **7 days** maximum. The current export remains incomplete, non-deployable, staging-only/default-off, and unavailable to learners. | 22-category coverage and all export release gates remain open. |
| PayPal subscription | Request renewal cancellation for a verified closure; preserve local linkage until PayPal confirms provider status. Cancellation is not a refund. Statutory transaction/tax records use an applicable event-based rule, not an invented universal duration. | Provider API confirmation/retry and synthetic tests pending; no cancellation was run. |
| AI and external processors | Require Groq Global ZDR for learner inference; do not use batch/file persistence, fine-tuning or LoRA for learner content. Cloudflare Workers AI is permitted only for stateless inference with logging, caching and stateful storage disabled, after contract/route evidence. | Groq ZDR state, agreements and Cloudflare DPA acceptance/route activation remain unverified. |
| Logs and telemetry | Supabase Free operational logs: **1 day** maximum. GitHub Actions CI logs may follow the public repository's documented **90-day** default only for synthetic fixtures. No learner prompts, transcripts, tokens, session IDs, direct identifiers or full URL/search strings in application logs. | Hostinger's read-only Node.js environment/log APIs returned zero managed variable names, zero last-day runtime log lines/entries and an empty web-server error log; hidden `.env`, CDN/support and external sinks remain unverified. |
| Backups and restore | Customer-controlled encrypted backup copies: **30 days** maximum. Hostinger-managed snapshots remain subject to provider expiry; restore suppression tombstones persist until all pre-closure snapshots expire plus **30 days**. Restores must be quarantined and replay tombstones before traffic or processor egress. | Hostinger backup archive now exists; Supabase off-device dump, expiry controls, restore rehearsal and tombstone replay remain incomplete. |
| Completion receipt | Retain the per-category receipt for **365 days** from verified closure. Distinguish “account access closed” from “all data erased”. Any pending, retained, unverified or failed required category prohibits a full-erasure claim. | Receipt contract approved; cross-system orchestration and real completion receipts are not implemented. |

No numeric duration is assigned to statutory financial/tax records or to external provider processing until the applicable legal basis and account-specific provider evidence are established. Any legal hold must identify its specific records, authority, scope and review date; it is not a blanket indefinite retention rule.

### 2.1 Historical production operational evidence — 13 December 2026

The production Supabase project was reported `ACTIVE_HEALTHY` in `us-west-2`, on PostgreSQL `17.11.0.018`. The connected organization reports the **Free** plan.

A read-only unified-log query used the provider's default rolling 24-hour window. It returned 1,995 records across these 11 sources; per-source first/last timestamps are UTC:

| Log source | Events | First observed (UTC) | Last observed (UTC) |
|---|---:|---|---|
| auth_audit_logs | 22 | 2026-12-12 14:36:04 | 2026-12-13 13:06:45 |
| auth_logs | 250 | 2026-12-12 14:36:04 | 2026-12-13 13:14:24 |
| edge_logs | 562 | 2026-12-12 14:36:03 | 2026-12-13 13:14:24 |
| function_edge_logs | 521 | 2026-12-12 14:36:04 | 2026-12-13 13:14:25 |
| function_logs | 357 | 2026-12-12 14:36:04 | 2026-12-13 13:15:36 |
| pgbouncer_logs | 104 | 2026-12-12 14:40:57 | 2026-12-13 13:46:27 |
| postgres_logs | 89 | 2026-12-12 14:38:31 | 2026-12-13 13:18:32 |
| realtime_logs | 7 | 2026-12-12 17:32:45 | 2026-12-12 20:05:42 |
| storage_logs | 11 | 2026-12-12 17:32:40 | 2026-12-12 20:05:43 |
| supavisor_logs | 2 | 2026-12-13 02:30:53 | 2026-12-13 02:30:54 |
| workflow_run_logs | 70 | 2026-12-12 17:32:30 | 2026-12-12 20:05:43 |

The query inspected **attribute names and counts only**, not log messages or field values. The observed names include authentication actor/user identifiers; gateway request IP, user-agent, URL/path and `request.search`; authenticated-user and JWT subject/session references; function execution/request IDs; Postgres query/session identifiers; and Storage request/tenant metadata. This establishes that the log streams contain privacy-relevant metadata fields, not that learner prompts or transcript bodies were logged. Actual values, exact logging configuration, access controls, log drains outside Supabase, and downstream sink deletion were not inspected.

Supabase's current documentation lists 1-day API/database log retention for Free projects. The separate Logs Query usage guide (updated 23 October 2026) is explicitly marked **Not yet enforced**: it says query usage is tracked, but the allowance and degraded-state consequences have not begun and an enforcement timeline will be announced before they take effect. The guide describes a future degraded-state rule that would reduce Free-plan log retention to 1 hour after an allowance overage; that one-hour figure is therefore not an observed or currently enforced control. The organization's actual query usage/degraded state was not inspected. The observed rolling-window snapshot is not proof of complete provider-side deletion or of retention in other systems.

### 2.2 Backup evidence and omissions — historical baseline, superseded where noted below

The connected organization reports the Free plan. Supabase's current backup guide states that automatic daily backups are provided on Pro, Team and Enterprise plans, and recommends manual CLI exports for Free projects. The repository's `scripts/backup-supabase-free-tier.sh` creates private logical dumps of custom roles, application-managed schema and application-managed table data, and checksum files. It expressly excludes Supabase-managed Auth and Storage schemas, Storage object bytes, extension-created schemas, Edge Function source/configuration, project secrets, Auth provider settings, DNS and hosting files.

The helper's existence and passing mocked CI test do not prove that a current production Supabase backup has been executed, copied off-device, encrypted elsewhere, or assigned an approved expiry. It is a **partial logical backup**, not a complete platform backup. A deletion workflow must separately inventory and protect every excluded category and every copy.

**16 December 2026 Hostinger recheck:** the connected Hostinger account returned daily scheduled file/database snapshots for `einsteinminds.com`; the latest observed scheduled snapshot was 15 December 2026 08:34:05 UTC (files 292,242,139 bytes; database snapshots 23,699 and 1,420 bytes). The API exposed a 49-day snapshot listing window. A fresh account backup request completed at 17:44:10 UTC on 15 December 2026; request `01a27acb-586b-7deb-8f33-cf55a1848f37`, archive `b7e3675d675b5188195bb417051ca185`. The recent restore-history query returned zero records. This verifies a Hostinger backup archive exists, not that it has been downloaded/off-device, that its expiry policy is approved, that it covers Supabase data, or that a restore succeeds. No restore was performed.

**Official provider references (rechecked 14 December 2026):**
- [Supabase Logs in Studio — plan-based retention](https://supabase.com/docs/guides/observability/logs)
- [Supabase Manage Logs Query usage — degraded-state behavior](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query)
- [Supabase Database Backups — Free-plan manual export guidance](https://supabase.com/docs/guides/platform/backups)
- [Supabase Free-plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups)

### 2.3 Retention implementation rule

The owner-approved periods above are policy defaults. Engineering must implement them as explicit, testable lifecycle configuration, not as undocumented hard-coded cleanup behavior. The period does not start until its stated trigger event is recorded. Exceptions must be category-scoped, attributable and reviewable. A retention approval does not establish that a deletion job, provider-side expiry or backup expiry has run.

## 3. Proposed lifecycle orchestration

The proposed workflow is a retryable, idempotent cross-system saga; it must not pretend that several independent providers and databases share one atomic transaction.

1. **Request and verify.** Create a closure request with a random request identifier and idempotency key. Verify account control and confirmation. Do not accept a client-supplied user ID as authority.
2. **Freeze new activity.** Once verified, block new sign-ins and new account-scoped processing through a server-enforced closure state. Revoke/expire active sessions using trusted server-side controls.
3. **Prepare export.** Generate the approved account-wide export (or record that it was declined/not requested where policy permits). Make its scope and exclusions visible before access is removed.
4. **Resolve billing.** Inspect provider state, request cancellation according to the approved behavior, and persist the provider response. Do not delete the local subscription reference while provider state is unknown. Do not imply cancellation or refund without provider confirmation.
5. **Apply primary-data dispositions.** Execute the approved per-category delete, retain, anonymize or unlink action. Handle tenant relationships, consent events, reviewer attribution and audit records explicitly.
6. **Dispatch processor dispositions.** Use a durable outbox and retryable workers. Record each processor request, response, timestamp and evidence. A timeout is pending/unknown, not success.
7. **Track log and backup disposition.** Apply approved log controls; record backup expiry state. On every restore, replay closure tombstones/suppression before exposing restored data or restarting processors.
8. **Issue an honest receipt.** Report the state of each data category and external system, including retained or pending data and any item that could not be verified.

Recommended state progression:

`requested → verified → activity_frozen → export_prepared → billing_resolved → primary_data_disposition → processor_disposition_pending → backup_expiry_pending → closed_with_receipt`

The implementation must also support retry, cancellation before irreversible processing where policy allows, and explicit blocked/failed/held states. A state name must never imply a stronger result than its verified evidence.

## 4. Required technical invariants

- **Server authority:** user identity comes from verified Auth/session context and trusted server-side records, never from a request-body owner ID.
- **Idempotency:** repeating the same request cannot duplicate cancellation, erase unrelated users' data, or create contradictory receipts.
- **Durability:** external work is recorded in a transactional outbox or equivalent durable queue before acknowledging the step.
- **Least privilege:** deletion and provider actions use narrowly scoped server-side credentials; no service-role credential reaches the browser.
- **Isolation:** every deletion query is owner-scoped and tested against same-tenant and cross-tenant records.
- **Audit integrity:** retained events have a documented actor-reference strategy; no silent cascade or attribution loss is accepted.
- **No false success:** timeouts, unavailable processors, unverified backups and pending provider responses remain pending/unknown.
- **Restore safety:** a restore must reapply deletion tombstones before data is served or sent to processors.
- **Billing correctness:** local subscription metadata is not evidence of provider cancellation; cancellation is not evidence of a refund.
- **Export integrity:** export has a manifest, category coverage, generation timestamp, integrity checks and explicit exclusions.
- **Privacy minimization:** prompts, transcripts, credentials and direct identifiers are excluded from logs/exports unless the approved scope requires them.
- **Fail closed:** incomplete inventory, missing policy approval or unknown external state blocks a claim of full erasure.

## 5. Minimum closure receipt

The receipt must identify the request and completion time, then report every relevant category independently:

- application workspace/profile and feature data;
- learning evidence, consent and eligibility audit;
- tenant relationships, roles and authority history;
- billing/subscription provider state;
- each AI and non-AI processor;
- operational logs and telemetry;
- primary object storage and other file stores;
- backups and restore-suppression state.

Allowed category states: `completed`, `pending`, `retained`, `not_applicable`, `unverified`, or `failed`. Each non-completed item needs a plain-language reason and, when known, the next review/expiry event. Do not expose internal secrets or unnecessary personal data in the receipt.

## 6. Release gates

A self-service account-closure implementation remains blocked until all of the following are true:

1. Every policy decision has an identified approver and an approved disposition; no retention duration is invented.
2. Production and staging data inventories include application tables, Auth dependencies, storage, exports, logs, backups and active processors.
3. Consent/eligibility retention and reviewer attribution have a tested disposition that does not silently destroy approved audit evidence or strand the Auth deletion.
4. Tenant roles, learner relationships and authority-event history have a tested lifecycle.
5. Account-wide export has demonstrated category coverage and honest exclusions.
6. Active billing cancellation is verified against the provider; failure and timeout behavior is covered.
7. Each active processor has verified route/configuration and documented deletion/retention behavior, or remains explicitly pending in customer disclosures.
8. Logs and backups have approved controls; restore replay of deletion tombstones is tested.
9. The orchestrator passes authenticated, cross-owner, idempotency, retry, timeout, partial-failure and receipt tests in isolated CI.
10. The product's closure-complete wording matches only the evidence actually obtained.

**Current decision:** the nine policy dispositions are owner-approved, but the lifecycle remains **not implemented**. Self-service account deletion remains unavailable. This approval does not authorize production deployment, Auth deletion, hosted schema changes, subscription cancellation, provider deletion requests, or a claim of complete erasure.
### 2.3 Fresh production log inventory — 15 December 2026

A fresh read-only Supabase unified-log query over the rolling 24-hour window returned **1,577 events across 12 sources**. The observed first and last event timestamps were **14 December 2026 15:52:42.756787 UTC** and **15 December 2026 15:28:30.498000 UTC**. The query returned aggregate counts, source names and attribute-key names only; no individual log values, message bodies, prompts or user identifiers were read.

| Log source | Events |
|---|---:|
| auth_audit_logs | 18 |
| auth_logs | 222 |
| edge_logs | 469 |
| function_edge_logs | 292 |
| function_logs | 246 |
| pgbouncer_logs | 115 |
| postgres_logs | 74 |
| postgrest_logs | 7 |
| realtime_logs | 13 |
| storage_logs | 17 |
| supavisor_logs | 2 |
| workflow_run_logs | 102 |
| **Total** | **1,577** |

Attribute names observed include authentication actor/user identifiers; gateway request URL/path/search metadata, IP address and user-agent fields; authenticated-user and JWT subject/session references; function execution/request IDs and timing/memory metrics; PostgreSQL query/session metadata; Storage request/tenant metadata; Realtime trace metadata; and workflow/container identifiers. The Auth log sources also expose a generic `msg` field name. The existence of a key does not establish what its values contain.

The key-name inventory did not expose explicit `prompt`, `messages`, `request.body` or `content` attribute names in the inspected sources. This is **not proof** that prompt/document content is absent: no individual values were inspected, and `request.search`, `request.url` and generic `msg` values remain unreviewed. Production log values, Supabase query-budget/degraded state, non-Supabase sinks and downstream deletion remain unverified. The documented nominal Free-plan platform log retention remains one day; actual retention configuration was not independently tested in this query.

This snapshot supersedes the 13 December 2026 aggregate inventory as the latest observed window. It does not certify deletion, retention compliance or the absence of personal data in logs.



## 9. Owner authorization and remaining evidence gates — 16 December 2026

The owner approved all nine policy dispositions described in §2. That approval closes the policy-approval gate only. It does not close technical acceptance or provider evidence gates.

### Provider retention and contractual controls

**Groq (primary production inference route):** the tracked production Agent uses the Groq-compatible OpenAI chat-completions route by default, and the deployed Agent v89/Tutor-preview v77 source files were byte-for-byte identical to current GitHub `main`. Groq's current public data documentation says inference inputs/outputs are not retained by default, but may be temporarily logged for reliability troubleshooting or suspected abuse for up to 30 days; Batch input/output files are retained for 30 days; and fine-tuning/LoRA weights and training data persist until deleted by the customer. Global ZDR is available in Data Controls and disables customer-data retention for reliability/abuse monitoring and features that require persistence. The account-level ZDR and persistence-feature controls were not inspected. Groq states customer data is retained in U.S.-located GCP buckets when retention occurs. Its public DPA §10 allows a customer to request deletion before or at termination of the Services Agreement, within a maximum of 180 days, except where law requires retention or data is archived in backups for secure isolation. That clause is not a per-learner deletion receipt or proof of account-specific DPA acceptance. The connected Groq account's acceptance, service order, region and current subprocessor notices remain unverified.

**Cloudflare Workers AI (optional route):** Cloudflare's Workers AI data-usage policy (updated 16 October 2026) describes no retention after standard stateless inference and no training of models on Customer Content. The policy explicitly carves out stateful storage (including R2/KV/Durable Objects/Vectorize), AI Gateway logging/caching, application logs, asynchronous/batch jobs, uploaded files/adapters and other stateful features. Cloudflare DPA v6.4 is effective 3 April 2026, but only from the date the customer signs or otherwise agrees. Its clause 3.1(i) provides a customer choice to delete or return all Personal Data (including copies) after termination/expiry of the Main Agreement or completion of the Service, except where applicable law requires retention; it does not give a specific number of days. The DPA also provides 30 days' advance notice of new/replacement subprocessors and a 10-day objection window. The connected Cloudflare account's acceptance, active route, AI Gateway logging/cache, stateful features and model/region configuration were not inspected.

The policy requirement is stricter than merely relying on public terms: obtain account-specific evidence of Groq Global ZDR and the applicable DPA/terms; verify Cloudflare's DPA acceptance and that any enabled path is stateless with logging/caching/stateful features disabled. Do not record a provider request, public policy statement or timeout as a deletion receipt.

### Telemetry and logging

A fresh read-only production unified-log query on 16 December 2026 returned **1,725 events across 12 Supabase log sources**, from 14 December 2026 17:53:12.531839 UTC through 15 December 2026 17:32:55.331267 UTC. The query read source counts and attribute-key names only, not individual log values. Keys included authentication actor/user IDs, client IP/request URL/search metadata, authenticated-user and JWT subject/session references, function execution IDs and PostgreSQL session/query metadata.

Repository searches did not find active PostHog, Datadog, Amplitude, Mixpanel, Logtail or Axiom integrations. A `SENTRY_DSN` variable appears only in an unrelated legacy shell file; no active Sentry initialization was found in the reviewed app source. This source search is not a complete infrastructure inventory. GitHub Actions public-repository logs/artifacts have a documented 90-day default; CI is required to use synthetic fixtures only. Hostinger's read-only Node.js environment-variable inventory returned an empty list; the last-day Node.js runtime log API returned `total_lines: 0` and no entries; the website error-log API returned an empty list. No raw log values were read. This narrows the inspected Hostinger-managed runtime log evidence but does not inspect hidden `.env` files, CDN/access analytics, support/customer-success systems, external log drains or provider-held copies. Those sinks remain unverified and cannot be marked disposed.

### Backup, restore and deletion completion

- Hostinger scheduled snapshots and the fresh completed archive are recorded in the machine-readable register. Hostinger restore history returned no recent restore operations. Backup archive presence does not prove restore readiness.
- Supabase organization is Free. Supabase documents that Free projects do not have automatic daily database backups; the repository helper is a partial logical dump and does not include managed Auth/Storage objects, secrets, Edge Function source/config, hosting files or DNS. No current Supabase off-device encrypted dump was verified.
- No restore rehearsal was run. No isolated closure-tombstone registry, signed tombstone sidecar, restore quarantine/replay gate or replay test is implemented. Therefore tombstone replay is **not verified**.
- No account-closure request was executed and no customer account was deleted. No PayPal cancellation, provider deletion request or refund was issued. The completion receipt contract is specified, but there are no real per-category closure receipts.

### Source-code and database logging recheck — 16 December 2026

A read-only production `pg_settings` query returned configuration values only: `log_statement=ddl`, `log_min_duration_statement=-1`, `log_min_error_statement=error`, `log_parameter_max_length_on_error=0`, `log_connections=off`, `log_disconnections=off`, `auto_explain.log_min_duration=10000` (10 seconds), `auto_explain.log_analyze=off`, and `pgaudit.log=none` (`pgaudit.log_parameter=off`). This indicates that routine DML text is not configured for general statement logging; DDL is logged, duration logging is disabled, and parameter capture in error logs is disabled. It does not cover edge gateway/Auth/Storage/Realtime/Edge Function logs.

A read-only fetch of all nine active production Supabase Edge Function bundles (Agent v89, Tutor-preview v77, platform-api v24, resource-search v43, admin-diagnostics v18, resource-outbound v34, provider-introduction v34, paypal-subscriptions v30 and paypal-webhook v27) found **87 console call sites across the deployed function bundles**, or 52 unique source call sites after accounting for the byte-identical Agent/preview entrypoints. No direct prompt, transcript, raw reply, Authorization, access-token or refresh-token variable was found in a console expression. Some error paths do log dynamic exception objects/messages, resource IDs, request IDs, model/provider metadata and statuses; those dynamic values were not inspected at runtime. The Agent benchmark logger records A/B provider mapping and aggregate statistics for administrator-only synthetic tasks, with `learnerDataUsed:false`; the examined console call does not log candidate answer text.

**Hostinger log directory caveat:** although the dedicated Node.js runtime and web-server error-log APIs returned no entries, the account home-level `.logs` directory contains `error_log_thesupertalent_welovepin_com` (27,776 bytes) and `mail.log` (1,117 bytes). Their contents and site attribution were not read. This leaves account-level log retention and deletion unverified.

### Account export hold

The coverage matrix remains `status: "incomplete"` with 22 source categories. The staging preview handler requires `ACCOUNT_EXPORT_PREVIEW_ENABLED=true`, rejects non-staging Supabase project references, and always returns an archive with `status: "incomplete"` and `deployable: false`. Production has no account-export-preview route. No learner-facing control or production archive endpoint may be added until every source category is proven, cloud/device state reconciles, exclusions are accepted, and the exact-head CI and release gates pass.

### Official provider and platform references

- [Groq — Your Data in GroqCloud](https://console.groq.com/docs/your-data) (inference: no retention by default; limited reliability/abuse logging up to 30 days; Batch 30 days; fine-tuning data until deleted; Global ZDR available)
- [Groq — Customer Data Processing Addendum](https://console.groq.com/docs/legal/customer-data-processing-addendum)
- [Groq — Subprocessors](https://console.groq.com/docs/legal/subprocessors)
- [Cloudflare — Workers AI Data Usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
- [Cloudflare — Customer DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) (v6.4, effective 3 April 2026 only after customer signature or agreement; delete/return after contract/service end, subject to law)
- [Supabase — Free-plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups)
- [GitHub — Artifact and log retention policies](https://docs.github.com/en/actions/administering-github-actions/usage-limits-billing-and-administration)

**Release disposition:** policy decisions approved; implementation incomplete; provider contracts/settings pending verification; account-wide export remains incomplete and unavailable; complete account closure remains unavailable until all release gates are evidenced.


### Production account-closure runtime audit — 16 December 2026

A read-only catalog inspection of production project `fxxjainrhtdezyzbqynn` inspected object names and foreign-key metadata only; it did not read user rows, email addresses, payloads or other account content.

- The inspected application schemas contain **17 tables** (16 in `public`, one in `private`). No account-closure request, tombstone, outbox or completion-receipt table exists.
- A search of application-owned `public` and `private` routines returned **zero** names matching deletion, closure, tombstone, receipt or retention. There is no deployed application-owned deletion/closure routine in those schemas.
- The catalog returned **22 foreign keys targeting `auth.users`**: 17 use `ON DELETE CASCADE` and 5 use `ON DELETE SET NULL`. This includes application tables for profiles, workspaces, entitlements, PayPal subscriptions, access requests, contribution submissions, reviewer attribution and usage records, as well as Supabase-managed Auth relations.
- The database has no independent, restore-safe tombstone sidecar or quarantine/replay mechanism. A restore can therefore roll back any database-local suppression state unless that state is held independently and replayed before service/processor egress.

**Disposition:** this is a hard release blocker. Do not delete any production Auth user or infer that cascading row deletion is a complete closure. A real closure needs a verified request and identity, immediate access/session revocation, durable independent tombstone evidence, per-category processing and provider outcomes, an honest completion receipt, and a restore-time suppression replay proof. The current production database has none of the required closure ledger objects, and this audit did not create them or alter production.

### Provider-account and backup proof boundary — 16 December 2026

The installed integrations expose no Groq or Cloudflare account-control action for inspecting the customer's console settings or accepted agreements. No provider credentials were read. Consequently Groq Global ZDR, the account's Groq DPA acceptance, Cloudflare DPA acceptance, and Cloudflare AI Gateway logging/cache/stateful-feature settings remain **unverified**. Public provider terms and the source-level provider host allowlist are not account-level proof.

Hostinger confirms the manual account archive and two database snapshots described above. The Hostinger backup API exposes snapshot inventory, request history and restore history, but no archive-download link or safe restore-to-isolated-target operation for this production hosting account. Restore history is empty. The archive has not been verified off-device, and its expiry policy has not been verified. Do not restore over the live site. Supabase Free-tier backup coverage remains incomplete for managed Auth/Storage data, Storage object bytes, Edge Function config/source, project secrets and external settings.

**Release disposition:** provider protection, recoverability and deletion completion are not proven. The account-export and account-closure release holds remain in force.

### Source-level provider routing controls — 16 December 2026

The current shared primary-provider URL resolver permits only `https://api.groq.com/openai/v1` for normal inference. It rejects unapproved hosts, non-HTTPS URLs, credentials, non-default ports, query strings, fragments and path changes. The only HTTP exception is the exact internal Supabase mock endpoint when explicitly enabled by CI. The deployed Agent source sets `redirect: "error"` for model discovery, normal inference, optional GPU routes, the administrator GPU pilot and the Groq/Cloudflare comparative benchmark. The provider-health endpoint checks trusted administrator access before returning a sanitized hostname-only diagnostic. `scripts/test-ai-provider-wiring.mjs` asserts these properties.

The production Agent v89 and Agent Tutor-preview v77 remain active and have the same deployed source SHA, matching the reviewed source. The comparative benchmark is administrator-only and uses synthetic tasks (`learnerDataUsed:false`); it is not evidence of a learner-facing Cloudflare route.

**Limit:** these code-level controls reduce destination spoofing and redirect risk. They cannot prove Groq Global ZDR is enabled, prove the Groq DPA has been accepted, prove that account-level abuse/reliability retention is disabled, or prove Cloudflare contracts and account logging/storage settings. Those account-level controls remain unverified.